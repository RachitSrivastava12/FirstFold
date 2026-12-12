import { createHash } from "node:crypto";
import { z } from "zod";
import { ERROR_CATALOG, type StageError } from "@/lib/analysis/errors";
import {
  PROSPECT_SCHEMA_VERSION,
  prospectResearchSchema,
  type DiscardReason,
  type Prospect,
  type ProspectResearch,
  type ResearchStep,
  type ResearchView,
} from "@/lib/intelligence/prospects";
import type { CustomerInsights, ProductProfile } from "@/lib/intelligence/schema";
import { AppError, toAppError } from "@/lib/server/app-error";
import { getResearchLimits } from "@/lib/server/env";
import { registrableDomain } from "@/lib/server/extraction/discovery";
import { scrapePage, searchWeb, type SearchResult } from "@/lib/server/extraction/firecrawl";
import { cleanMarkdown, wordCount } from "@/lib/server/extraction/website";
import { generateStructured } from "@/lib/server/llm";
import {
  buildCandidates,
  findPublicContact,
  looksAddressedToAi,
  NON_COMPANY_DOMAINS,
  type Candidate,
} from "@/lib/server/research/candidates";
import {
  prospectAssessmentMessages,
  prospectAssessmentOutputSchema,
  rankProspects,
  topicTerms,
  researchPlanMessages,
  researchPlanOutputSchema,
  validateQueries,
  verifyProspect,
  type CandidateForAssessment,
  type RawAssessment,
} from "@/lib/server/research/model";
import type { AnalysisStore, ResearchKind, ResearchRun } from "@/lib/server/store/types";
import { assertSafeFetchedUrl, resolveSafeWebsite, type LookupFn } from "@/lib/server/url-safety";

/**
 * Prospect research: a resumable job, one step per request.
 *
 *   plan    one model call: segments → observable criteria → search queries
 *   search  web search per query (cached), two at a time; 429 → back off once
 *   read    read each candidate's page and homepage (cached), two at a time,
 *           with SSRF checks before and after; continues across requests
 *   assess  model call per batch of four candidates; every quote, name and
 *           signal is then verified against the pages we read
 *   done    ranked, deduplicated prospects are stored with stats, limitations
 *           and resource usage
 *
 * A run belongs to one analysis (and so one owner). It never changes the
 * analysis's own status: if research fails, the website and product analysis
 * are untouched. Anything partial (a failed search, a budget limit) is kept
 * and reported as a limitation instead of failing the run.
 */

const KIND: ResearchKind = "prospects";
const LEASE_SECONDS = 75;
const MAX_STEP_ATTEMPTS = 3;
const SEARCH_TIMEOUT_MS = 20_000;
const PAGE_TIMEOUT_MS = 15_000;
const PAGE_MAX_CHARS = 4_500;
const ASSESS_BATCH = 4;
/** Don't start new provider work with less than this left in the request. */
const RESERVE_MS = 20_000;
const MAX_BACKOFF_MS = 8_000;

export type ResearchDeps = {
  store: AnalysisStore;
  llm?: typeof generateStructured;
  search?: typeof searchWeb;
  scrape?: typeof scrapePage;
  lookup?: LookupFn;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string, details: Record<string, unknown>) => void;
  /** Absolute deadline for this request (ms). */
  deadline?: number;
};

/* ----------------------------------------------------------------------------
 * Working state (persisted between steps; validated on read)
 * ------------------------------------------------------------------------- */

const pageStateSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  content: z.string(),
  links: z.array(z.string()).max(200),
});

const stateSchema = z.object({
  plan: z
    .array(z.object({ segment: z.number().int(), criteria: z.string(), queries: z.array(z.string()) }))
    .optional(),
  searches: z
    .record(z.string(), z.object({ segment: z.number().int(), results: z.array(z.any()), failed: z.boolean() }))
    .optional(),
  candidates: z
    .array(
      z.object({
        id: z.string(),
        domain: z.string(),
        url: z.string(),
        title: z.string(),
        description: z.string(),
        segments: z.array(z.number().int()),
        hits: z.number().int(),
        bestPosition: z.number().int(),
        pagesPlanned: z.array(z.string()),
      }),
    )
    .optional(),
  pages: z
    .record(z.string(), z.object({ status: z.enum(["ok", "failed", "unsafe", "addressed_to_ai", "off_site", "empty"]), page: pageStateSchema.nullable() }))
    .optional(),
  assessments: z.record(z.string(), z.any()).optional(),
  assessedBatches: z.number().int().optional(),
  discarded: z.record(z.string(), z.number().int()).optional(),
  limitations: z.array(z.string()).optional(),
  usage: z
    .object({ searchCredits: z.number(), scrapeCredits: z.number(), llmCalls: z.number().int(), llmTokens: z.number().int() })
    .optional(),
  searchResultCount: z.number().int().optional(),
  /** Rate-limit retries per page URL. */
  pageRetries: z.record(z.string(), z.number().int()).optional(),
  searchStopped: z.boolean().optional(),
});
type State = z.infer<typeof stateSchema>;
type CandidateState = NonNullable<State["candidates"]>[number];

function emptyUsage() {
  return { searchCredits: 0, scrapeCredits: 0, llmCalls: 0, llmTokens: 0 };
}

function addLimitation(state: State, text: string) {
  state.limitations = [...new Set([...(state.limitations ?? []), text])].slice(0, 8);
}

function discard(state: State, reason: DiscardReason, count = 1) {
  state.discarded = { ...(state.discarded ?? {}), [reason]: ((state.discarded ?? {})[reason] ?? 0) + count };
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 40);

/* ----------------------------------------------------------------------------
 * Public API
 * ------------------------------------------------------------------------- */

type Context = { analysisId: string; domain: string; profile: ProductProfile; customers: CustomerInsights };

/** Loads the owner's analysis and checks research can run on it. */
async function loadContext(store: AnalysisStore, analysisId: string, ownerHash: string): Promise<Context> {
  const record = await store.getForOwner(analysisId, ownerHash);
  if (!record) throw new AppError("not_found", `analysis ${analysisId}`);
  const intelligence = await store.getIntelligence(analysisId);
  if (!intelligence.profile || !intelligence.customers || intelligence.customers.segments.length === 0) {
    throw new AppError("insufficient_content", "Research needs a product profile and customer segments");
  }
  return { analysisId, domain: record.domain, profile: intelligence.profile, customers: intelligence.customers };
}

/** Starts research for an analysis the caller owns (or restarts a failed run). Rate limited. */
export async function startProspectResearch(deps: ResearchDeps, analysisId: string, ownerHash: string): Promise<ResearchView | null> {
  const { store } = deps;
  await loadContext(store, analysisId, ownerHash);
  const existing = await store.getResearch(analysisId, KIND);
  if (existing && existing.status !== "failed") return toResearchView(existing);

  const limits = getResearchLimits();
  for (const check of [
    { key: "research:global", limit: limits.globalDaily, code: "budget_exceeded" as const },
    { key: `research:owner:${ownerHash.slice(0, 32)}`, limit: limits.perSessionDaily, code: "rate_limited" as const },
  ]) {
    const result = await store.consumeRateLimit(check.key, 86_400, check.limit);
    if (!result.allowed) throw new AppError(check.code, `${check.key} exceeded`, { retryAfterSeconds: result.retryAfterSeconds });
  }
  await store.startResearch(analysisId, KIND);
  const run = await store.getResearch(analysisId, KIND);
  return run ? toResearchView(run) : null;
}

/** Runs the next step, if one is due. Safe to call from several tabs: steps are leased. */
export async function advanceProspectResearch(deps: ResearchDeps, analysisId: string, ownerHash: string): Promise<ResearchView | null> {
  const { store } = deps;
  const context = await loadContext(store, analysisId, ownerHash);
  const before = await store.getResearch(analysisId, KIND);
  if (!before || before.status === "completed" || before.status === "failed") return before ? toResearchView(before) : null;

  const token = await store.claimResearch(analysisId, KIND, LEASE_SECONDS, MAX_STEP_ATTEMPTS);
  if (!token) {
    const now = await store.getResearch(analysisId, KIND);
    return now ? toResearchView(now) : null;
  }
  const run = (await store.getResearch(analysisId, KIND))!;
  const parsed = stateSchema.safeParse(run.state);
  const state: State = parsed.success ? parsed.data : {};
  const log = deps.log ?? ((message, details) => console.error(`[research] ${message}`, details));

  let next: { step: ResearchStep; result?: ProspectResearch };
  try {
    next = await runStep(deps, context, run.step, state);
  } catch (error) {
    const appError = toAppError(error);
    log("step failed", { analysisId, step: run.step, attempt: run.stepAttempts, code: appError.code, detail: appError.detail });
    // Out of credits or misconfigured: stop now. Otherwise the step is retried on the next request.
    const fatal = !appError.retryable || run.stepAttempts >= MAX_STEP_ATTEMPTS;
    await store.saveResearch(analysisId, KIND, token, {
      status: fatal ? "failed" : "queued",
      step: run.step,
      state,
      result: null,
      resultVersion: null,
      error: fatal ? researchError(appError) : null,
      resetAttempts: false,
    });
    const after = await store.getResearch(analysisId, KIND);
    return after ? toResearchView(after) : null;
  }

  const saved = await store.saveResearch(analysisId, KIND, token, {
    status: next.step === "done" ? "completed" : "queued",
    step: next.step,
    state: next.step === "done" ? { usage: state.usage } : state,
    result: next.result ?? null,
    resultVersion: next.result ? PROSPECT_SCHEMA_VERSION : null,
    error: null,
    resetAttempts: true,
  });
  if (!saved) log("step result discarded: lease lost", { analysisId, step: run.step });
  if (next.result) {
    log("research completed", {
      analysisId,
      prospects: next.result.prospects.length,
      completeness: next.result.completeness,
      usage: next.result.usage,
      discarded: next.result.stats.discarded,
    });
  }
  const after = await store.getResearch(analysisId, KIND);
  return after ? toResearchView(after) : null;
}

function researchError(error: AppError): StageError {
  return { ...error.toStageError(), retryable: error.code !== "config_missing" };
}

/* ----------------------------------------------------------------------------
 * Steps
 * ------------------------------------------------------------------------- */

async function runStep(
  deps: ResearchDeps,
  context: Context,
  step: ResearchStep,
  state: State,
): Promise<{ step: ResearchStep; result?: ProspectResearch }> {
  state.usage ??= emptyUsage();
  switch (step) {
    case "plan":
      await planStep(deps, context, state);
      return { step: "search" };
    case "search":
      return (await searchStep(deps, context, state)) ? { step: "read" } : { step: "search" };
    case "read":
      return (await readStep(deps, state)) ? { step: "assess" } : { step: "read" };
    case "assess": {
      const finished = await assessStep(deps, context, state);
      return finished ? { step: "done", result: finalise(context, state) } : { step: "assess" };
    }
    case "done":
      throw new AppError("internal", "research already done");
  }
}

function timeLeft(deps: ResearchDeps): number {
  const clock = deps.clock ?? Date.now;
  return (deps.deadline ?? clock() + 55_000) - clock();
}

async function planStep(deps: ResearchDeps, context: Context, state: State) {
  const limits = getResearchLimits();
  const llm = deps.llm ?? generateStructured;
  const { data, usage } = await llm({
    schema: researchPlanOutputSchema,
    name: "research_plan",
    messages: researchPlanMessages(context.profile, context.customers),
    maxOutputTokens: 2_000,
    temperature: 0.3,
    timeoutMs: 30_000,
    maxAttempts: 2,
    deadline: deps.deadline,
  });
  state.usage!.llmCalls += 1;
  state.usage!.llmTokens += usage.totalTokens;
  const plan = validateQueries(data, {
    segmentCount: context.customers.segments.length,
    productName: context.profile.productName.value,
    domain: context.domain,
    maxQueries: limits.maxQueries,
  });
  if (plan.length === 0) throw new AppError("invalid_output", "Research plan had no usable queries");
  state.plan = plan;
  state.searches = {};
}

/** Returns true when every query has been searched (or searching had to stop). */
async function searchStep(deps: ResearchDeps, context: Context, state: State): Promise<boolean> {
  const limits = getResearchLimits();
  const search = deps.search ?? searchWeb;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const queue = (state.plan ?? []).flatMap((entry) => entry.queries.map((query) => ({ query, segment: entry.segment })));
  state.searches ??= {};
  const pending = queue.filter((item) => !state.searches![item.query]);

  const run = async (item: { query: string; segment: number }) => {
    if (state.searchStopped || timeLeft(deps) < RESERVE_MS) return;
    const cacheKey = `search:v1:${hash(`${item.query}|${limits.resultsPerQuery}`)}`;
    const cached = await deps.store.getCached(cacheKey);
    if (Array.isArray(cached)) {
      state.searches![item.query] = { segment: item.segment, results: cached, failed: false };
      return;
    }
    const attempt = () =>
      search({
        query: item.query,
        limit: limits.resultsPerQuery,
        excludeDomains: [context.domain, ...NON_COMPANY_DOMAINS.slice(0, 25)],
        timeoutMs: SEARCH_TIMEOUT_MS,
      });
    try {
      let results: SearchResult[];
      try {
        results = await attempt();
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code !== "provider_busy") throw appError;
        // Rate limited (free plan: 10 searches/minute). Back off once, then give up on this query.
        await sleep(Math.min((appError.retryAfterSeconds ?? 5) * 1000, MAX_BACKOFF_MS));
        results = await attempt();
      }
      state.usage!.searchCredits += 2 * Math.max(1, Math.ceil(results.length / 10));
      state.searches![item.query] = { segment: item.segment, results, failed: false };
      await deps.store.putCached(cacheKey, results, limits.cacheTtlSeconds);
    } catch (error) {
      const appError = toAppError(error);
      state.searches![item.query] = { segment: item.segment, results: [], failed: true };
      if (appError.code === "budget_exceeded") {
        state.searchStopped = true;
        addLimitation(state, "Our web search budget ran out, so some searches didn't run.");
      } else if (appError.code === "config_missing") {
        throw appError;
      } else {
        addLimitation(state, "Some searches failed or timed out, so results are incomplete.");
      }
    }
  };

  // Two at a time, matching the provider's free-plan concurrency.
  for (let index = 0; index < pending.length; index += 2) {
    await Promise.all(pending.slice(index, index + 2).map(run));
  }

  const done = queue.every((item) => state.searches![item.query]) || state.searchStopped === true;
  if (!done) return false;

  const batches = Object.values(state.searches).map((entry) => ({ segment: entry.segment, results: entry.results as SearchResult[] }));
  state.searchResultCount = batches.reduce((sum, batch) => sum + batch.results.length, 0);
  if (Object.values(state.searches).every((entry) => entry.failed)) {
    // Nothing to work with: forget the failures so the retry searches again.
    state.searches = {};
    state.searchStopped = false;
    throw new AppError(state.limitations?.some((text) => text.includes("budget")) ? "budget_exceeded" : "provider_busy", "Every search failed");
  }
  const { candidates } = buildCandidates(batches, { exclude: [context.domain], max: limits.maxCandidates });
  let pagesLeft = limits.maxPages;
  state.candidates = candidates.map((candidate: Candidate, index) => {
    const found = new URL(candidate.url);
    const planned = [candidate.url];
    // The page that matched, plus the homepage to confirm who the company is.
    if (found.pathname.replace(/\/$/, "") !== "") planned.push(`${found.protocol}//${found.hostname}/`);
    const take = planned.slice(0, Math.max(0, Math.min(planned.length, pagesLeft)));
    pagesLeft -= take.length;
    return { ...candidate, id: `C${index + 1}`, pagesPlanned: take };
  });
  if (candidates.length === 0) addLimitation(state, "Search found no company websites to check, only articles, directories or social pages.");
  state.pages = {};
  return true;
}

/** Reads planned pages until done or out of time. Returns true when every page has an outcome. */
async function readStep(deps: ResearchDeps, state: State): Promise<boolean> {
  const limits = getResearchLimits();
  const scrape = deps.scrape ?? scrapePage;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  state.pages ??= {};
  state.pageRetries ??= {};
  let throttled = false;
  const queue = (state.candidates ?? []).flatMap((candidate) => candidate.pagesPlanned.map((url) => ({ url, candidate })));
  const pending = queue.filter((item) => !state.pages![item.url]);

  const read = async ({ url, candidate }: { url: string; candidate: CandidateState }) => {
    if (timeLeft(deps) < RESERVE_MS) return;
    const pageId = `${candidate.id}P${candidate.pagesPlanned.indexOf(url) + 1}`;
    const cacheKey = `page:v1:${hash(url)}`;
    const cached = pageStateSchema.omit({ id: true }).safeParse(await deps.store.getCached(cacheKey));
    if (cached.success) {
      let sameCompany = false;
      try {
        sameCompany = registrableDomain(new URL(cached.data.url).hostname) === candidate.domain;
      } catch {
        // A malformed cached URL must not become prospect evidence.
      }
      state.pages![url] = sameCompany
        ? { status: looksAddressedToAi(cached.data.content) ? "addressed_to_ai" : "ok", page: { ...cached.data, id: pageId } }
        : { status: "off_site", page: null };
      return;
    }
    try {
      await resolveSafeWebsite(url, deps.lookup);
    } catch {
      state.pages![url] = { status: "unsafe", page: null };
      return;
    }
    try {
      const page = await scrape({ url, fullPage: false, screenshot: false, timeoutMs: PAGE_TIMEOUT_MS, maxAgeMs: limits.cacheTtlSeconds * 1000 });
      state.usage!.scrapeCredits += 1;
      try {
        await assertSafeFetchedUrl(page.finalUrl, deps.lookup);
      } catch {
        state.pages![url] = { status: "unsafe", page: null };
        return;
      }
      if (registrableDomain(new URL(page.finalUrl).hostname) !== candidate.domain) {
        state.pages![url] = { status: "off_site", page: null };
        return;
      }
      if ((page.statusCode !== null && page.statusCode >= 400) || wordCount(page.markdown) < 40) {
        state.pages![url] = { status: "empty", page: null };
        return;
      }
      const { content } = cleanMarkdown(page.markdown, PAGE_MAX_CHARS);
      const stored = { url: page.finalUrl, title: page.title, content, links: page.links.slice(0, 200) };
      await deps.store.putCached(cacheKey, stored, limits.cacheTtlSeconds);
      state.pages![url] = { status: looksAddressedToAi(page.markdown) ? "addressed_to_ai" : "ok", page: { ...stored, id: pageId } };
    } catch (error) {
      const appError = toAppError(error);
      if (appError.code === "budget_exceeded" || appError.code === "config_missing") throw appError;
      if (appError.code === "provider_busy") {
        // Rate limited (free plan: 10 scrapes/minute). Leave the page pending and slow down.
        const retries = (state.pageRetries![url] ?? 0) + 1;
        state.pageRetries![url] = retries;
        if (retries >= 4) state.pages![url] = { status: "failed", page: null };
        throttled = true;
        await sleep(Math.min((appError.retryAfterSeconds ?? 6) * 1000, MAX_BACKOFF_MS));
        return;
      }
      state.pages![url] = { status: "failed", page: null };
    }
  };

  for (let index = 0; index < pending.length; index += 2) {
    if (timeLeft(deps) < RESERVE_MS) break;
    await Promise.all(pending.slice(index, index + 2).map(read));
    // After a rate limit, hand back to the next request rather than hammering the provider.
    if (throttled) break;
  }
  const done = queue.every((item) => state.pages![item.url]);
  if (done && queue.some((item) => state.pages![item.url]?.status === "failed")) {
    addLimitation(state, "Some company pages couldn't be read, so those companies weren't assessed.");
  }
  return done;
}

function candidatesForAssessment(state: State): Array<CandidateForAssessment & { websiteUrl: string; links: string[]; hits: number }> {
  return (state.candidates ?? []).flatMap((candidate) => {
    const outcomes = candidate.pagesPlanned.map((url) => state.pages?.[url]);
    if (outcomes.some((outcome) => outcome?.status === "addressed_to_ai")) return [];
    const pages = outcomes.flatMap((outcome) => (outcome?.status === "ok" && outcome.page ? [outcome.page] : []));
    if (pages.length === 0) return [];
    const home = new URL(pages[0].url);
    return [
      {
        id: candidate.id,
        domain: candidate.domain,
        pages: pages.map((page) => ({ id: page.id, url: page.url, title: page.title, content: page.content })),
        websiteUrl: `${home.protocol}//${home.hostname}/`,
        links: pages.flatMap((page) => page.links),
        hits: candidate.hits,
      },
    ];
  });
}

/** Assesses one batch per call while time allows. Returns true when every candidate is assessed. */
async function assessStep(deps: ResearchDeps, context: Context, state: State): Promise<boolean> {
  const llm = deps.llm ?? generateStructured;
  const ready = candidatesForAssessment(state);
  state.assessments ??= {};
  let pending = ready.filter((candidate) => !state.assessments![candidate.id]);
  while (pending.length > 0) {
    if (Object.keys(state.assessments).length > 0 && timeLeft(deps) < 35_000) return false;
    const batch = pending.slice(0, ASSESS_BATCH);
    const { data, usage } = await llm({
      schema: prospectAssessmentOutputSchema,
      name: "prospect_assessment",
      messages: prospectAssessmentMessages(context.profile, context.customers, batch),
      maxOutputTokens: 7_000,
      temperature: 0.2,
      timeoutMs: 40_000,
      maxAttempts: 2,
      deadline: deps.deadline,
    });
    state.usage!.llmCalls += 1;
    state.usage!.llmTokens += usage.totalTokens;
    for (const candidate of batch) {
      state.assessments[candidate.id] = data.candidates.find((item) => item.candidateId.trim().toUpperCase() === candidate.id) ?? { missing: true };
    }
    state.assessedBatches = (state.assessedBatches ?? 0) + 1;
    pending = ready.filter((candidate) => !state.assessments![candidate.id]);
  }
  return true;
}

function finalise(context: Context, state: State): ProspectResearch {
  const limits = getResearchLimits();
  const researchedAt = new Date().toISOString();
  const segments = context.customers.segments.map((segment) => segment.name);
  const ready = candidatesForAssessment(state);
  const assessed = ready.map((candidate) => ({ candidate, raw: state.assessments?.[candidate.id] }));

  // Outcomes for candidates that never reached assessment.
  for (const candidate of state.candidates ?? []) {
    const outcomes = candidate.pagesPlanned.map((url) => state.pages?.[url]?.status);
    if (outcomes.includes("addressed_to_ai")) discard(state, "addressed_to_ai");
    else if (!ready.some((item) => item.id === candidate.id)) discard(state, outcomes.includes("unsafe") ? "unsafe" : "unreadable");
  }

  // What the product is used for, in words a relevant quote would share.
  const topics = topicTerms([
    ...context.profile.capabilities.map((item) => item.value),
    ...context.profile.useCases.flatMap((item) => [item.workflow, item.outcome, ...item.capabilities]),
    ...context.customers.segments.flatMap((segment) => [segment.name, ...segment.painPoints]),
    context.profile.primaryProblem.value ?? "",
    context.profile.category.value ?? "",
  ]);
  const kept: Array<{ prospect: Prospect; hits: number }> = [];
  for (const { candidate, raw } of assessed) {
    if (!raw || (raw as { missing?: boolean }).missing) {
      discard(state, "unreadable");
      continue;
    }
    const outcome = verifyProspect(raw as RawAssessment, candidate, {
      segments,
      researchedAt,
      publicContact: findPublicContact(candidate.links, candidate.domain),
      topics,
    });
    if ("discard" in outcome) discard(state, outcome.discard);
    else kept.push(outcome);
  }
  const prospects = rankProspects(kept, limits.maxProspects);
  if (kept.length > prospects.length) discard(state, "duplicate", kept.length - prospects.length);

  if (prospects.length === 0 && (state.candidates?.length ?? 0) > 0) {
    addLimitation(state, "None of the companies we checked had public evidence strong enough to show. That's better than guessing.");
  }
  addLimitation(state, "Fit is based on each company's public pages. None of them has told us they want to buy.");

  const failedSearches = Object.values(state.searches ?? {}).filter((entry) => entry.failed).length;
  const failedPages = Object.values(state.pages ?? {}).filter((entry) => entry.status === "failed").length;
  const research: ProspectResearch = {
    version: PROSPECT_SCHEMA_VERSION,
    generatedAt: researchedAt,
    completeness: failedSearches > 0 || failedPages > 0 || state.searchStopped ? "partial" : "complete",
    segments: (state.plan ?? []).map((entry) => ({
      name: segments[entry.segment] ?? "Segment",
      criteria: entry.criteria,
      queries: entry.queries,
    })),
    prospects,
    stats: {
      queries: Object.keys(state.searches ?? {}).length,
      searchResults: state.searchResultCount ?? 0,
      candidates: state.candidates?.length ?? 0,
      pagesRead: Object.values(state.pages ?? {}).filter((entry) => entry.status === "ok").length,
      discarded: state.discarded ?? {},
    },
    limitations: state.limitations ?? [],
    usage: state.usage ?? emptyUsage(),
  };
  return prospectResearchSchema.parse(research);
}

/* ----------------------------------------------------------------------------
 * View
 * ------------------------------------------------------------------------- */

export function toResearchView(run: ResearchRun): ResearchView {
  const state = stateSchema.safeParse(run.state);
  const pages = state.success ? state.data.pages ?? {} : {};
  const planned = state.success ? (state.data.candidates ?? []).reduce((sum, candidate) => sum + candidate.pagesPlanned.length, 0) : 0;
  const result = run.status === "completed" ? prospectResearchSchema.safeParse(run.result) : null;
  const error = run.error
    ? {
        code: run.error.code,
        title: ERROR_CATALOG[run.error.code]?.title ?? "Research didn't finish",
        message: run.error.message,
        retryable: run.error.retryable,
      }
    : null;
  return {
    status: run.status === "completed" && !result?.success ? "failed" : run.status,
    step: run.step,
    startedAt: run.createdAt,
    updatedAt: run.updatedAt,
    progress: {
      queries: state.success ? Object.keys(state.data.searches ?? {}).length : 0,
      candidates: state.success ? state.data.candidates?.length ?? 0 : 0,
      pagesRead: Object.values(pages).filter((entry) => entry.status === "ok").length,
      pagesPlanned: planned,
    },
    result: result?.success ? result.data : null,
    error:
      error ??
      (run.status === "completed" && !result?.success
        ? { code: "invalid_output", title: "Research didn't finish", message: ERROR_CATALOG.invalid_output.message, retryable: true }
        : null),
  };
}
