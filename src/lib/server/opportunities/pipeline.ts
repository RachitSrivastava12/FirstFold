import { createHash } from "node:crypto";
import { z } from "zod";
import { ERROR_CATALOG } from "@/lib/analysis/errors";
import {
  OPPORTUNITY_SCHEMA_VERSION,
  RESEARCH_TRACKS,
  buyerModelLabel,
  competitorSchema,
  opportunitySchema,
  opportunityResearchSchema,
  plannedQuerySchema,
  rejectedCandidateSchema,
  researchStrategySchema,
  usageSchema,
  type Competitor,
  type MarketSynthesis,
  type Opportunity,
  type OpportunityResearch,
  type PlannedQuery,
  type RejectedCandidate,
  type RejectionReason,
  type ResearchStrategy,
  type ResearchTrack,
  type ResearchUsage,
  type SourceProvider,
  SOURCE_PROVIDERS,
  SOURCE_TYPES,
  PROFILE_KINDS,
} from "@/lib/intelligence/opportunities";
import type { ResearchStep } from "@/lib/intelligence/prospects";
import { AppError, toAppError } from "@/lib/server/app-error";
import { getExaApiKey, getOpportunityLimits, getResearchLimits } from "@/lib/server/env";
import { registrableDomain } from "@/lib/server/extraction/discovery";
import { scrapePage, searchWeb } from "@/lib/server/extraction/firecrawl";
import { cleanMarkdown, wordCount } from "@/lib/server/extraction/website";
import { generateStructured } from "@/lib/server/llm";
import { ASSESS_BATCH, assessmentMessages, assessmentSchema, type RawAssessment } from "@/lib/server/opportunities/assess";
import { buildProductBrief, type ProductBrief } from "@/lib/server/opportunities/brief";
import { canSpend, capFor, emptyUsage, estimateUsd, getPrices, recordSpend, reserveDurably, type OpportunityLimits, type Spend } from "@/lib/server/opportunities/budget";
import { homepageUrl, parseFounderCompetitor, verifyCompetitor, type CompetitorPage } from "@/lib/server/opportunities/competitors";
import { competitorProfileMessages, competitorProfilesSchema, evidenceRefs, fallbackPricingUrl, pricingLink, synthesisMessages, synthesisSchema, verifyProfile, verifySynthesis, type CompetitorPages } from "@/lib/server/opportunities/market";
import { planMessages,
  refineMessages, researchPlanSchema, validatePlan, webTimeFilter } from "@/lib/server/opportunities/plan";
import { checkGithubRepo, fetchHnAbout, PUBLISHING_DOMAINS, searchExa, searchGithubIssues, searchGithubRepos, searchHackerNews, searchWebSources, type ProviderSearch } from "@/lib/server/opportunities/providers";
import { findContactRoute, painEvidence, qualify, rankOpportunities, teamPageLink, teamPeopleSchema, teamPeopleMessages, verifyTeamPeople, type PainEvidence } from "@/lib/server/opportunities/qualify";
import { individualBuyers, priority, screenCandidate, type ScreenContext } from "@/lib/server/opportunities/screen";
import { isPublishingPlatform, ownerKey, profilesFromHnAbout, profilesFromPage } from "@/lib/server/opportunities/profiles";
import { dedupeSources, needsPageRead, type FoundSource } from "@/lib/server/opportunities/sources";
import { mergeWithPrevious, previousResult } from "@/lib/server/opportunities/merge";
import { buildStrategy, sourcePolicy, strategyMessages, strategyProposalSchema, trackQuotas, type SourcePolicy } from "@/lib/server/opportunities/strategy";
import { TRIAGE_BATCH, TRIAGE_REJECTION, triageMessages, triageRemoves, triageSchema } from "@/lib/server/opportunities/triage";
import { advanceLeasedRun } from "@/lib/server/research/engine";
import { looksAddressedToAi } from "@/lib/server/research/candidates";
import type { AnalysisStore, ResearchRun } from "@/lib/server/store/types";
import { assertSafeFetchedUrl, resolveSafeWebsite, type LookupFn } from "@/lib/server/url-safety";

/**
 * Opportunity research: a resumable job on the shared research engine, in
 * three tracks (customers, demand, distribution).
 *
 *   plan     phase "strategy": one model call decides what kind of product
 *            this is, who buys it, which customer segments to test and who
 *            the competitors are; competitors are confirmed on their own
 *            sites; a deterministic policy picks the sources per track.
 *            phase "plan": one model call writes track-specific queries;
 *            quotas, permissions and bans are applied deterministically.
 *   search   providers run; results are normalised, deduplicated, screened
 *            by deterministic rules (free) and prioritised.
 *   read     phase "triage": one cheap model call per 40 candidates drops
 *            obvious misses from one-line summaries. Then the survivors that
 *            fit the budget are read (web pages, SSRF-checked, cached).
 *   assess   compact excerpts go to the model in batches; every claim is
 *            verified and qualified deterministically per track.
 *   done     ranked opportunities per track, every rejection with its
 *            reason, the strategy, metrics, usage and limitations.
 *
 * Spend is reserved before every paid request, in the run's state and in a
 * durable counter outside it (see reserveDurably), so caps hold across
 * retries, crashes and lost leases.
 */

export const KIND = "opportunities" as const;
/** Bump when the strategy step changes meaning; an unplanned run with an older strategy re-plans. */
export const STRATEGY_VERSION = 2;
const LEASE_SECONDS = 75;
const MAX_STEP_ATTEMPTS = 3;
const RESERVE_MS = 15_000;
const ASSESS_RESERVE_MS = 35_000;
const SEARCH_TIMEOUT_MS = 15_000;
const PAGE_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MS = 8_000;
const STORED_BODY_CHARS = 6_000;

export type OpportunityDeps = {
  store: AnalysisStore;
  llm?: typeof generateStructured;
  searchWeb?: typeof searchWeb;
  /** Resolves an opaque search redirect to its destination (tests inject a stub; never loads the page). */
  resolveRedirect?: (url: string) => Promise<string | null>;
  scrape?: typeof scrapePage;
  /** Used by the Hacker News and GitHub providers. */
  fetch?: typeof fetch;
  lookup?: LookupFn;
  /** SSRF check for a URL before and after reading it. Defaults to the real DNS-checked guard. */
  assertSafeUrl?: (url: string) => Promise<unknown>;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string, details: Record<string, unknown>) => void;
  /** Absolute deadline for this request (ms). */
  deadline?: number;
  limits?: Partial<OpportunityLimits>;
  /** Exa key for tests; defaults to EXA_API_KEY. Never stored or logged. */
  exaApiKey?: string;
  /** Evaluation-only cache bypass. Production callers leave this unset. */
  bypassCache?: boolean;
};

/* ----------------------------------------------------------------------------
 * Persisted working state (validated on read)
 * ------------------------------------------------------------------------- */

const foundSourceSchema = z.object({
  key: z.string(),
  provider: z.enum(SOURCE_PROVIDERS),
  url: z.string(),
  title: z.string().nullable(),
  snippet: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
  author: z.string().nullable(),
  publishedAt: z.string().nullable(),
  body: z.string().nullable(),
  context: z.string().nullable(),
  track: plannedQuerySchema.shape.track,
  angle: plannedQuerySchema.shape.angle,
  query: z.string(),
  segment: z.string().nullable(),
  hits: z.number().int(),
  meta: z.object({
    state: z.enum(["open", "closed"]).optional(),
    repository: z.string().optional(),
    threadTitle: z.string().optional(),
    points: z.number().optional(),
    comments: z.number().optional(),
    reactions: z.number().optional(),
    authorAssociation: z.string().optional(),
    repo: z.object({ stars: z.number(), checked: z.literal(true) }).optional(),
    pageDomain: z.string().optional(),
    opaque: z.boolean().optional(),
    siteName: z.string().optional(),
    contactRoute: z.object({ kind: z.enum(["contact_page", "role_email"]), value: z.string() }).optional(),
    /** Profile links the prospect publishes (own site, own platform page, or own HN "about"). */
    profiles: z.array(z.object({ kind: z.enum(PROFILE_KINDS), url: z.string(), via: z.enum(["own_site", "source_page", "provider_api"]) })).optional(),
    teamPage: z.string().optional(),
    teamPeople: z.array(z.object({ name: z.string(), role: z.string().nullable(), sourceUrl: z.string(), quote: z.string() })).optional(),
  }),
});

const providerStatSchema = z.object({ requests: z.number().int(), results: z.number().int(), failed: z.number().int() });
const count = z.number().int().optional();

const stateSchema = z.object({
  phase: z.enum(["strategy", "competitors", "plan"]).optional(),
  strategyVersion: z.number().int().optional(),
  /** Assessment finished; the market synthesis is next. */
  assessDone: z.boolean().optional(),
  /** Hacker News profiles looked up for people who qualified. */
  peopleEnriched: z.boolean().optional(),
  /**
   * Findings that already passed every rule, published while the run
   * continues. Recomputed from all assessments each time (so deduplication
   * and ranking hold); the final result replaces it.
   */
  provisional: z.object({ at: z.string(), opportunities: z.array(z.unknown()), pain: z.array(z.unknown()) }).optional(),
  /** Team pages of the strongest companies read for named decision-makers. */
  decisionMakersDone: z.boolean().optional(),
  /** Competitor pages read and profiled (runs alongside the searches). */
  competitorsProfiled: z.boolean().optional(),
  /** 1: the planned searches. 2: a targeted follow-up from what pass 1 found and rejected. */
  pass: z.union([z.literal(1), z.literal(2)]).optional(),
  /** Sources assessed in pass 1, kept for the final result while pass 2 runs. */
  done: z.array(foundSourceSchema).optional(),
  /** Why pass 2 ran (or why it didn't), for the report. */
  passNote: z.string().optional(),
  readPhase: z.enum(["triage", "read"]).optional(),
  startedAtMs: z.number().optional(),
  brief: z.any().optional(),
  strategy: researchStrategySchema.optional(),
  developerAudience: z.boolean().optional(),
  /** Decided once, at the strategy step: Exa configured and given a budget. */
  exaAvailable: z.boolean().optional(),
  competitors: z.array(competitorSchema).optional(),
  substitutes: z.array(z.string()).optional(),
  plan: z.array(plannedQuerySchema).optional(),
  searched: z.record(z.string(), z.enum(["ok", "failed", "skipped"])).optional(),
  found: z.array(foundSourceSchema).optional(),
  triaged: z.record(z.string(), z.string()).optional(),
  selected: z.array(z.string()).optional(),
  reads: z.record(z.string(), z.enum(["ok", "failed", "unsafe", "off_site", "empty", "injection", "skipped"])).optional(),
  readRetries: z.record(z.string(), z.number().int()).optional(),
  /** GitHub repository look-ups, by owner/name. */
  repoChecks: z.record(z.string(), z.object({ ok: z.boolean(), stars: z.number(), reason: z.string().nullable() })).optional(),
  assessments: z.record(z.string(), z.any()).optional(),
  usage: usageSchema.optional(),
  providers: z.partialRecord(z.enum(SOURCE_PROVIDERS), providerStatSchema).optional(),
  rejected: z.array(rejectedCandidateSchema).optional(),
  rejectionCounts: z.record(z.string(), z.number().int()).optional(),
  duplicates: count,
  /** Unique sources across every search, before screening. */
  discovered: count,
  screenedOut: count,
  triagedOut: count,
  eligibleNotAssessed: count,
  repositoriesRejected: count,
  /** Unique sources whose content we had for assessment. */
  fetched: count,
  candidatesByTrack: z.partialRecord(z.enum(RESEARCH_TRACKS), z.number().int()).optional(),
  limitations: z.array(z.string()).optional(),
  /** The last completed result, kept by a restart ("Research deeper"): shown while this run works, merged into its result. */
  previous: z.unknown().optional(),
});
export type OpportunityState = z.infer<typeof stateSchema>;

/**
 * Saved state is validated on every read. A run with no state starts fresh;
 * a run whose state no longer validates fails its step instead of silently
 * starting over (which would repeat paid work until the spend ledger stops it).
 */
export function parseState(raw: unknown): OpportunityState {
  if (raw === null || raw === undefined || (typeof raw === "object" && Object.keys(raw as object).length === 0)) return {};
  const parsed = stateSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues[0]?.path.join(".") ?? "unknown";
  throw new AppError("internal", `Saved research state is invalid at ${where}`);
}

/** For read-only views: never throws. */
function viewState(raw: unknown): OpportunityState {
  try {
    return parseState(raw);
  } catch {
    return {};
  }
}

function addLimitation(state: OpportunityState, text: string) {
  state.limitations = [...new Set([...(state.limitations ?? []), text])].slice(0, 12);
}

function addRejected(state: OpportunityState, item: RejectedCandidate) {
  state.rejectionCounts = { ...(state.rejectionCounts ?? {}), [item.reason]: ((state.rejectionCounts ?? {})[item.reason] ?? 0) + 1 };
  // Keep a readable sample; counts stay exact.
  if ((state.rejected ?? []).length < 200) state.rejected = [...(state.rejected ?? []), item];
}

const reject = (source: FoundSource, reason: RejectionReason, detail: string | null = null): RejectedCandidate => ({
  url: source.url,
  title: source.title?.slice(0, 300) ?? null,
  provider: source.provider,
  track: source.track,
  reason,
  detail: detail?.slice(0, 300) ?? null,
});

function providerStat(state: OpportunityState, provider: SourceProvider, change: { requests?: number; results?: number; failed?: number }) {
  const current = state.providers?.[provider] ?? { requests: 0, results: 0, failed: 0 };
  state.providers = {
    ...(state.providers ?? {}),
    [provider]: { requests: current.requests + (change.requests ?? 0), results: current.results + (change.results ?? 0), failed: current.failed + (change.failed ?? 0) },
  };
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 40);

/* ----------------------------------------------------------------------------
 * Context
 * ------------------------------------------------------------------------- */

type Context = {
  analysisId: string;
  brief: ProductBrief;
  runKey: string;
  /** Saves the state mid-step (while the lease holds), so verified findings show before the step ends. */
  checkpoint?: () => Promise<void>;
};

async function loadBrief(store: AnalysisStore, analysisId: string, ownerHash: string): Promise<ProductBrief> {
  const record = await store.getForOwner(analysisId, ownerHash);
  if (!record) throw new AppError("not_found", `analysis ${analysisId}`);
  const [intelligence, founder] = await Promise.all([store.getIntelligence(analysisId), store.getFounderContext(analysisId)]);
  if (!intelligence.profile) throw new AppError("insufficient_content", "Opportunity research needs a product profile");
  return buildProductBrief({ domain: record.domain, profile: intelligence.profile, customers: intelligence.customers, founder });
}

function limitsFor(deps: OpportunityDeps): OpportunityLimits {
  return { ...getOpportunityLimits(), ...(deps.limits ?? {}) };
}

function timeLeft(deps: OpportunityDeps): number {
  const clock = deps.clock ?? Date.now;
  return (deps.deadline ?? clock() + 55_000) - clock();
}

function policyOf(state: OpportunityState): SourcePolicy {
  const strategy = state.strategy!;
  return sourcePolicy(strategy.archetype, state.developerAudience ?? false, state.exaAvailable ?? false);
}

function screenContext(deps: OpportunityDeps, context: Context, state: OpportunityState): ScreenContext {
  return { brief: context.brief, strategy: state.strategy!, competitors: state.competitors ?? [], now: (deps.clock ?? Date.now)(), recencyDays: limitsFor(deps).recencyDays };
}

/* ----------------------------------------------------------------------------
 * Public API
 * ------------------------------------------------------------------------- */

/** Starts research (or restarts a failed run) for an analysis the caller owns. Rate limited. */
export async function startOpportunityResearch(deps: OpportunityDeps, analysisId: string, ownerHash: string): Promise<ResearchRun | null> {
  const { store } = deps;
  await loadBrief(store, analysisId, ownerHash);
  const existing = await store.getResearch(analysisId, KIND);
  if (existing && existing.status !== "failed") return existing;
  const limits = getResearchLimits();
  for (const check of [
    { key: "opportunities:global", limit: limits.globalDaily, code: "budget_exceeded" as const },
    { key: `opportunities:owner:${ownerHash.slice(0, 32)}`, limit: limits.perSessionDaily, code: "rate_limited" as const },
  ]) {
    const result = await store.consumeRateLimit(check.key, 86_400, check.limit);
    if (!result.allowed) throw new AppError(check.code, `${check.key} exceeded`, { retryAfterSeconds: result.retryAfterSeconds });
  }
  await store.startResearch(analysisId, KIND);
  return store.getResearch(analysisId, KIND);
}

/** Runs the next step if one is due. Safe to call concurrently: steps are leased. */
export async function advanceOpportunityResearch(deps: OpportunityDeps, analysisId: string, ownerHash: string): Promise<ResearchRun | null> {
  const brief = await loadBrief(deps.store, analysisId, ownerHash);
  return advanceLeasedRun<OpportunityState>({
    store: deps.store,
    analysisId,
    kind: KIND,
    leaseSeconds: LEASE_SECONDS,
    maxAttempts: MAX_STEP_ATTEMPTS,
    log: deps.log,
    parseState,
    // Keep only what explains the result; working data (source bodies) is dropped.
    finalState: (state) => ({ usage: state.usage, startedAtMs: state.startedAtMs }),
    runStep: async (step, state, run, checkpoint) => {
      // The brief is fixed at the start, so a mid-run edit can't mix two versions.
      state.brief ??= brief;
      // Paid requests need the persistent spend ledger; without it, refuse rather than spend unguarded.
      if (!run.runId) throw new AppError("config_missing", "Research spend ledger missing: apply supabase/migrations/20261216000000_research_spend_ledger.sql");
      const context: Context = { analysisId, brief: state.brief as ProductBrief, runKey: run.runId, checkpoint: () => checkpoint(state) };
      try {
        const next = await runStep(deps, context, step, state);
        return { step: next.step, state, result: next.result, resultVersion: OPPORTUNITY_SCHEMA_VERSION };
      } catch (error) {
        // A late failure that would end the run must not throw away what was already verified.
        const partial = await finishPartially(deps, context, state, toAppError(error), run.stepAttempts >= MAX_STEP_ATTEMPTS);
        if (!partial) throw error;
        return { step: "done", state, result: partial, resultVersion: OPPORTUNITY_SCHEMA_VERSION };
      }
    },
  });
}

/** Drives a run to the end in one process: for the evaluation command and tests. Never used by a request. */
export async function runOpportunityResearchToCompletion(
  deps: OpportunityDeps,
  analysisId: string,
  ownerHash: string,
  options: { maxSteps?: number; stepBudgetMs?: number } = {},
): Promise<ResearchRun | null> {
  await startOpportunityResearch(deps, analysisId, ownerHash);
  const clock = deps.clock ?? Date.now;
  let run: ResearchRun | null = null;
  for (let index = 0; index < (options.maxSteps ?? 40); index += 1) {
    run = await advanceOpportunityResearch({ ...deps, deadline: clock() + (options.stepBudgetMs ?? 55_000) }, analysisId, ownerHash);
    if (!run || run.status === "completed" || run.status === "failed") return run;
  }
  return run;
}

/**
 * When a step fails for good (the run's spend budget is used up, or its last
 * retry failed) after some sources were already assessed, the run finishes
 * with what was verified and says so, instead of failing and discarding it.
 * Returns null when there is nothing verified to keep: the run then fails as
 * before (and the founder's research allowance is returned by the driver).
 */
async function finishPartially(deps: OpportunityDeps, context: Context, state: OpportunityState, error: AppError, lastAttempt: boolean): Promise<OpportunityResearch | null> {
  const fatal = error.code === "budget_exceeded" || !error.retryable || lastAttempt;
  const verified = Object.values(state.assessments ?? {}).some((raw) => Boolean(raw) && typeof raw === "object" && !("missing" in raw) && !("skipped" in raw));
  if (!fatal || error.code === "config_missing" || !state.strategy || !verified) return null;
  addLimitation(state, error.code === "budget_exceeded"
    ? "This run reached its research budget before every step finished. The results below are everything verified up to that point."
    : "A research step failed before the run finished. The results below are everything verified up to that point.");
  try {
    const { research, pain } = finalise(deps, context, state);
    // The synthesis never fails the run; with no budget left it records its own limitation.
    research.market = await marketStep(deps, context, state, research, pain);
    research.usage = { ...(state.usage as ResearchUsage) };
    research.completeness = "partial";
    return mergeWithPrevious(opportunityResearchSchema.parse(research), previousResult(state.previous));
  } catch (finaliseError) {
    deps.log?.("partial finalise failed", { analysisId: context.analysisId, code: toAppError(finaliseError).code });
    return null;
  }
}

/* ----------------------------------------------------------------------------
 * Steps
 * ------------------------------------------------------------------------- */

async function runStep(deps: OpportunityDeps, context: Context, step: ResearchStep, state: OpportunityState): Promise<{ step: ResearchStep; result?: OpportunityResearch }> {
  state.usage ??= emptyUsage();
  state.startedAtMs ??= (deps.clock ?? Date.now)();
  switch (step) {
    case "plan": {
      const phase = state.phase ?? "strategy";
      // A run planned by an older strategy (e.g. before buyer models) re-plans before searching.
      if (phase === "strategy" || (!state.plan && (state.strategyVersion ?? 1) < STRATEGY_VERSION)) {
        await strategyStep(deps, context, state);
        // Competitor profiling no longer blocks planning: it runs alongside the searches.
        state.phase = "plan";
        return { step: "plan" };
      }
      if (phase === "competitors") {
        // Runs planned before profiling moved alongside search.
        await competitorStep(deps, context, state);
        state.competitorsProfiled = true;
        state.phase = "plan";
        return { step: "plan" };
      }
      await planStep(deps, context, state);
      state.pass ??= 1;
      return { step: "search" };
    }
    case "search": {
      // Competitor pages have their own read allowance, so profiling them in parallel never takes prospect reads.
      const [searched] = await Promise.all([
        searchStep(deps, context, state),
        state.competitorsProfiled ? Promise.resolve() : competitorStep(deps, context, state).then(() => { state.competitorsProfiled = true; }),
      ]);
      return searched ? { step: "read" } : { step: "search" };
    }
    case "read":
      if ((state.readPhase ?? "triage") === "triage") {
        if (await triageStep(deps, context, state)) {
          selectForAssessment(deps, state);
          state.readPhase = "read";
        }
        return { step: "read" };
      }
      {
        // Sources that need no page read (Hacker News, GitHub) are assessed while pages
        // are read, so the first verified findings appear without waiting for every read.
        const [read] = await Promise.all([
          readStep(deps, context, state),
          assessStep(deps, context, state, (source) => !needsPageRead(source.provider)).catch((error) => {
            if (toAppError(error).code !== "budget_exceeded") deps.log?.("early assessment failed", { analysisId: context.analysisId, code: toAppError(error).code });
            return false;
          }),
        ]);
        return read ? { step: "assess" } : { step: "read" };
      }
    case "assess": {
      if (!state.assessDone) {
        if (!(await assessStep(deps, context, state))) return { step: "assess" };
        // A targeted second pass when the first found too few prospects and budget remains.
        if ((state.pass ?? 1) === 1 && secondPassWanted(deps, context, state)) {
          if (timeLeft(deps) < ASSESS_RESERVE_MS) return { step: "assess" };
          if (await refineStep(deps, context, state)) return { step: "search" };
        }
        state.assessDone = true;
        // The synthesis gets its own request when this one is nearly out of time.
        if (timeLeft(deps) < ASSESS_RESERVE_MS) return { step: "assess" };
      }
      if (!state.peopleEnriched) {
        if (!(await enrichPeople(deps, context, state))) return { step: "assess" };
        state.peopleEnriched = true;
      }
      if (!state.decisionMakersDone) {
        await findDecisionMakers(deps, context, state);
        state.decisionMakersDone = true;
      }
      const { research, pain } = finalise(deps, context, state);
      research.market = await marketStep(deps, context, state, research, pain);
      // The synthesis call is part of this run's usage too.
      research.usage = { ...(state.usage as ResearchUsage) };
      return { step: "done", result: mergeWithPrevious(opportunityResearchSchema.parse(research), previousResult(state.previous)) };
    }
    case "done":
      throw new AppError("internal", "research already done");
  }
}

/**
 * Reserves one unit of spend, in the run's state and in the durable
 * counter, BEFORE the request is sent. False means the cap is reached.
 */
async function reserve(deps: OpportunityDeps, context: Context, state: OpportunityState, kind: Spend): Promise<boolean> {
  const limits = limitsFor(deps);
  if (!canSpend(state.usage!, limits, kind)) return false;
  // A single ledger for both search providers closes cross-provider races.
  if ((kind === "web_search" || kind === "exa") && !(await reserveDurably(deps.store, context.runKey, "search_total", limits.webSearches))) return false;
  if (!(await reserveDurably(deps.store, context.runKey, kind, capFor(limits, kind)))) return false;
  // A repository look-up is also a GitHub request: it must fit the shared durable GitHub cap too.
  if (kind === "repo_check" && !(await reserveDurably(deps.store, context.runKey, "github", limits.githubSearches))) return false;
  if (kind === "web_search" || kind === "exa" || kind === "scrape" || kind === "competitor_read" || kind === "llm") {
    const prices = getPrices();
    // Charge the conservative request maximum before it leaves the server.
    // Unused estimates remain reserved across retries and expired leases.
    const dollars = kind === "web_search" ? 2 * Math.ceil(limits.webResultsPerQuery / 10) * prices.firecrawlCredit
      : kind === "exa" ? prices.exaSearch
      : kind === "scrape" || kind === "competitor_read" ? prices.firecrawlCredit
      : 0.012 * prices.inputPerMillion + 0.008 * prices.outputPerMillion;
    if (!(await deps.store.reserveRunBudget(context.runKey, Math.max(1, Math.ceil(dollars * 1_000_000)), Math.floor(limits.hardBudgetUsd * 1_000_000)))) return false;
  }
  recordSpend(state.usage!, kind, { results: 0 });
  return true;
}

/** One model request per reserved unit; at most one retry, which is reserved too. */
async function callModel<T>(deps: OpportunityDeps, context: Context, state: OpportunityState, request: Parameters<typeof generateStructured<T>>[0]) {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (!(await reserve(deps, context, state, "llm"))) {
      if (lastError) throw lastError;
      throw new AppError("budget_exceeded", "Model call limit reached for this run");
    }
    try {
      const { data, usage } = await (deps.llm ?? generateStructured)<T>({ ...request, maxAttempts: 1, deadline: deps.deadline });
      state.usage!.llmInputTokens += usage.promptTokens;
      state.usage!.llmOutputTokens += usage.completionTokens;
      state.usage!.estimatedUsd = estimateUsd(state.usage!);
      if (usage.costUsd !== null) state.usage!.actualUsd = (state.usage!.actualUsd ?? 0) + usage.costUsd;
      return data;
    } catch (error) {
      lastError = error;
      const appError = toAppError(error);
      if (!appError.retryable || attempt === 2 || timeLeft(deps) < RESERVE_MS) throw appError;
    }
  }
  throw lastError;
}

type PageRead = { url: string; title: string | null; siteName: string | null; content: string; links: string[]; publishedTime: string | null };
const pageReadSchema = z.object({ url: z.string(), title: z.string().nullable(), siteName: z.string().nullable(), content: z.string(), links: z.array(z.string()), publishedTime: z.string().nullable() });

/** Reads one public page through Firecrawl with SSRF checks before and after, using the shared cache. */
/** Fewer words than this is an empty or script-only shell, not a page to quote. */
const MIN_PAGE_WORDS = 12;

/**
 * Firecrawl rate-limits per minute. After a 429, every read in this process
 * waits out the provider's retry-after (when the step has time) instead of
 * sending more requests, so a throttle never burns the run's read budget.
 */
const firecrawlCooldowns = new WeakMap<object, number>();
/** Milliseconds until Firecrawl may be called again, by the pipeline's clock. Shared by everything using this store. */
function firecrawlCooling(deps: OpportunityDeps): number {
  return (firecrawlCooldowns.get(deps.store) ?? 0) - (deps.clock ?? Date.now)();
}
function coolFirecrawl(deps: OpportunityDeps, seconds: number) {
  const until = (deps.clock ?? Date.now)() + Math.min(60, seconds) * 1000;
  firecrawlCooldowns.set(deps.store, Math.max(firecrawlCooldowns.get(deps.store) ?? 0, until));
}
const MAX_COOLDOWN_WAIT_MS = 15_000;

async function waitForFirecrawl(deps: OpportunityDeps) {
  const wait = firecrawlCooling(deps);
  if (wait <= 0) return;
  if (wait > MAX_COOLDOWN_WAIT_MS || timeLeft(deps) < wait + RESERVE_MS) {
    throw new AppError("provider_busy", "Firecrawl is cooling down after a rate limit", { retryAfterSeconds: Math.ceil(wait / 1000) });
  }
  await (deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))))(wait);
}

async function readPage(deps: OpportunityDeps, context: Context, state: OpportunityState, url: string, purpose: "prospect" | "competitor" = "prospect"): Promise<{ page: PageRead } | { status: "failed" | "unsafe" | "empty" | "skipped" }> {
  const cacheKey = `opp:page:v2:${hash(url)}`;
  const parsed = deps.bypassCache ? null : pageReadSchema.safeParse(await deps.store.getCached(cacheKey));
  if (parsed?.success) {
    state.usage!.cacheHits += 1;
    return { page: parsed.data };
  }
  const assertSafe = deps.assertSafeUrl ?? ((target: string) => resolveSafeWebsite(target, deps.lookup));
  try {
    await assertSafe(url);
  } catch {
    return { status: "unsafe" };
  }
  await waitForFirecrawl(deps);
  if (!(await reserve(deps, context, state, purpose === "competitor" ? "competitor_read" : "scrape"))) return { status: "skipped" };
  const ttl = getResearchLimits().cacheTtlSeconds;
  let page: Awaited<ReturnType<typeof scrapePage>>;
  try {
    page = await (deps.scrape ?? scrapePage)({ url, fullPage: false, screenshot: false, timeoutMs: PAGE_TIMEOUT_MS, maxAgeMs: ttl * 1000 });
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "provider_busy") coolFirecrawl(deps, appError.retryAfterSeconds ?? 10);
    throw error;
  }
  try {
    await (deps.assertSafeUrl ?? ((target: string) => assertSafeFetchedUrl(target, deps.lookup)))(page.finalUrl);
  } catch {
    return { status: "unsafe" };
  }
  if (page.statusCode !== null && page.statusCode >= 400) return { status: "failed" };
  // Short policy or booking pages are real evidence; only near-empty shells are dropped.
  if (wordCount(page.markdown) < MIN_PAGE_WORDS) return { status: "empty" };
  const { content } = cleanMarkdown(page.markdown, STORED_BODY_CHARS);
  // Contact routes are looked for in the raw text, before cleaning trims it.
  const stored: PageRead = { url: page.finalUrl, title: page.title, siteName: page.ogSiteName, content, links: page.links.slice(0, 300), publishedTime: page.publishedTime };
  if (!deps.bypassCache) await deps.store.putCached(cacheKey, stored, ttl);
  return { page: stored };
}

/* ---------------------------------- strategy ------------------------------ */

async function strategyStep(deps: OpportunityDeps, context: Context, state: OpportunityState) {
  const { brief } = context;
  const limits = limitsFor(deps);
  const retrievedAt = new Date((deps.clock ?? Date.now)()).toISOString();
  const proposal = await callModel(deps, context, state, {
    schema: strategyProposalSchema,
    name: "research_strategy",
    messages: strategyMessages(brief),
    maxOutputTokens: 3_000,
    temperature: 0.2,
    timeoutMs: 40_000,
  });
  // Exa only with a key and an explicit budget: it is never switched on silently.
  state.exaAvailable = limits.exaSearches > 0 && Boolean(deps.exaApiKey ?? getExaApiKey());
  const { strategy } = buildStrategy(proposal, brief, state.exaAvailable);
  state.strategy = strategy;
  state.strategyVersion = STRATEGY_VERSION;
  state.developerAudience = proposal.developerAudience || brief.developerFacing;

  const founderNamed = brief.founderCompetitors.map(parseFounderCompetitor);
  const suggestions = [
    ...founderNamed.map((item) => ({ name: item.name, homepage: item.homepage, kind: "direct" as const, basis: "founder" as const })),
    ...proposal.competitors.slice(0, 6).map((item) => ({ name: item.name.trim(), homepage: homepageUrl(item.homepage), kind: item.kind, basis: "public" as const })),
  ]
    .filter((item, index, all) => item.name && all.findIndex((other) => other.name.toLowerCase() === item.name.toLowerCase()) === index)
    // Never spend a read on the founder's own product.
    .filter((item) => item.name.toLowerCase() !== brief.name.toLowerCase() && !(item.homepage && new URL(item.homepage).hostname.replace(/^www\./, "").endsWith(brief.domain)));

  const verified: Competitor[] = [];
  let checks = 0;
  for (const suggestion of suggestions) {
    if (timeLeft(deps) < RESERVE_MS) {
      addLimitation(state, "Not every suggested competitor could be checked in time.");
      break;
    }
    let page: CompetitorPage | null = null;
    if (suggestion.homepage && checks < limits.competitorChecks) {
      checks += 1;
      try {
        const read = await readAfterThrottle(deps, context, state, suggestion.homepage);
        if ("page" in read && !looksAddressedToAi(read.page.content)) page = { url: read.page.url, title: read.page.title, description: null, content: read.page.content };
      } catch (error) {
        if (toAppError(error).code === "config_missing") addLimitation(state, "Web reading isn't configured, so competitors couldn't be checked against their own sites.");
      }
    }
    const competitor = verifyCompetitor(suggestion, page, brief, retrievedAt);
    if (competitor) verified.push(competitor);
  }
  state.competitors = verified.slice(0, 10);
  state.substitutes = proposal.manualSubstitutes.map((item) => item.trim().slice(0, 160)).filter(Boolean).slice(0, 3);
}

/* -------------------------------- competitors ----------------------------- */

/**
 * Reads each verified competitor's homepage (usually cached from the strategy
 * step) and its linked pricing page, then profiles them in one model call.
 * Every claim is checked against those pages. Never fails the run: without
 * profiles, competitors are still listed with their own positioning.
 */
/**
 * A competitor read that waits out one Firecrawl rate limit instead of
 * giving up: profiling runs beside search, so a 429 there is common, and the
 * shared cooldown would otherwise fail every later competitor instantly.
 */
async function readAfterThrottle(deps: OpportunityDeps, context: Context, state: OpportunityState, url: string, purpose: "prospect" | "competitor" = "competitor") {
  try {
    return await readPage(deps, context, state, url, purpose);
  } catch (error) {
    if (toAppError(error).code !== "provider_busy") throw error;
    const wait = Math.min(Math.max(firecrawlCooling(deps), 2_000), 30_000);
    if (timeLeft(deps) < wait + RESERVE_MS * 2) throw error;
    await (deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))))(wait);
    return readPage(deps, context, state, url, purpose);
  }
}

async function competitorStep(deps: OpportunityDeps, context: Context, state: OpportunityState) {
  const limits = limitsFor(deps);
  const competitors = (state.competitors ?? []).filter((item) => item.url && item.basis === "public").slice(0, limits.competitorChecks);
  if (competitors.length === 0) return;
  const items: CompetitorPages[] = [];
  let pricingReads = 0;
  try {
    for (const competitor of competitors) {
      if (timeLeft(deps) < RESERVE_MS * 2) {
        addLimitation(state, "Not every competitor's pricing could be checked in time.");
        break;
      }
      const home = await readAfterThrottle(deps, context, state, competitor.url!).catch(() => null);
      if (!home) continue;
      if (!("page" in home) || looksAddressedToAi(home.page.content)) continue;
      const pages = [{ url: home.page.url, content: home.page.content }];
      const pricing = pricingLink(home.page.url, home.page.links) ?? fallbackPricingUrl(home.page.url);
      if (pricing && pricingReads < limits.pricingReads) {
        pricingReads += 1;
        const read = await readAfterThrottle(deps, context, state, pricing).catch(() => null);
        if (read && "page" in read && !looksAddressedToAi(read.page.content)) pages.push({ url: read.page.url, content: read.page.content });
      }
      items.push({ competitor, pages });
    }
    if (items.length === 0) {
      addLimitation(state, "Competitor websites couldn't be read in this run, so capabilities and pricing aren't compared.");
      return;
    }
    // Name the ones that are missing rather than leaving silent gaps.
    const unread = competitors.filter((competitor) => !items.some((item) => item.competitor === competitor)).map((competitor) => competitor.name);
    if (unread.length > 0) addLimitation(state, `Couldn't read ${unread.slice(0, 3).join(", ")}${unread.length > 3 ? " and others" : ""}, so their capabilities and pricing aren't compared.`);
    const raw = await callModel(deps, context, state, {
      schema: competitorProfilesSchema,
      name: "competitor_profiles",
      messages: competitorProfileMessages(context.brief, items),
      maxOutputTokens: 4_000,
      temperature: 0,
      timeoutMs: 40_000,
    });
    const profiles = new Map(items.map((item, index) => [item.competitor.name, verifyProfile(raw.profiles.find((profile) => profile.id.trim().toUpperCase() === `P${index + 1}`), item, context.brief)]));
    state.competitors = (state.competitors ?? []).map((competitor) => (profiles.has(competitor.name) ? { ...competitor, profile: profiles.get(competitor.name)! } : competitor));
  } catch (error) {
    const appError = toAppError(error);
    deps.log?.("competitor profiles skipped", { code: appError.code });
    addLimitation(state, "Competitor capabilities and pricing couldn't be compared in this run; positioning is from their homepages only.");
  }
}

/* ---------------------------------- market -------------------------------- */

/** Pain points, gaps and experiments from this run's verified material. Never fails the run. */
async function marketStep(deps: OpportunityDeps, context: Context, state: OpportunityState, research: OpportunityResearch, pain: PainEvidence[] = []): Promise<MarketSynthesis | null> {
  const refs = evidenceRefs(research.opportunities, pain);
  const strategy = research.strategy;
  const input = {
    brief: context.brief,
    audience: `${buyerModelLabel(strategy.archetype, state.developerAudience ?? false)}. Buyer: ${strategy.buyer}. User: ${strategy.endUser}.`,
    opportunities: research.opportunities,
    competitors: research.competitors,
    substitutes: research.substitutes,
  };
  if (!refs.length && !research.opportunities.length && !research.competitors.length) {
    return { painPoints: [], gaps: [], experiments: [], limitations: ["This run found no verified material to build market intelligence from."] };
  }
  try {
    const { messages, others } = synthesisMessages(input, refs);
    const raw = await callModel(deps, context, state, { schema: synthesisSchema, name: "market_synthesis", messages, maxOutputTokens: 4_000, temperature: 0.2, timeoutMs: 40_000 });
    return verifySynthesis(raw, input, refs, others);
  } catch (error) {
    deps.log?.("market synthesis skipped", { code: toAppError(error).code });
    return { painPoints: [], gaps: [], experiments: [], limitations: ["Market synthesis couldn't run in this research. Competitors and opportunities from the same run are unaffected."] };
  }
}

/* ---------------------------------- plan ---------------------------------- */

async function planStep(deps: OpportunityDeps, context: Context, state: OpportunityState) {
  const limits = limitsFor(deps);
  const strategy = state.strategy as ResearchStrategy;
  const policy = policyOf(state);
  const held = heldForSecondPass(limits);
  const quotas = trackQuotas(strategy.archetype, policy, { ...limits, webSearches: limits.webSearches - held.searches, exaSearches: limits.exaSearches - held.exa });
  const output = await callModel(deps, context, state, {
    schema: researchPlanSchema,
    name: "opportunity_plan",
    messages: planMessages(context.brief, strategy, state.competitors ?? [], quotas),
    maxOutputTokens: 3_000,
    temperature: 0.3,
    timeoutMs: 30_000,
  });
  const plan = validatePlan(output, { brief: context.brief, strategy, policy, competitors: state.competitors ?? [], quotas });
  if (plan.length === 0) throw new AppError("invalid_output", "The research plan had no usable queries");
  for (const track of RESEARCH_TRACKS) {
    const wanted = Object.values(quotas[track]).some((value) => value > 0);
    if (wanted && !plan.some((item) => item.track === track)) addLimitation(state, `No usable ${track} queries were planned, so that track has no results.`);
  }
  state.plan = plan;
  state.searched = {};
}

/** Searches (and Exa searches) the first pass leaves for a targeted second pass. */
function heldForSecondPass(limits: OpportunityLimits): { searches: number; exa: number } {
  if (limits.secondPassSearches <= 0 || limits.webSearches < 8) return { searches: 0, exa: 0 };
  const searches = Math.min(limits.secondPassSearches, limits.webSearches - 6);
  return { searches, exa: limits.exaSearches >= 3 ? Math.min(1, searches) : 0 };
}

const prospectReadsUsed = (usage: ResearchUsage) => usage.firecrawlScrapes - (usage.competitorReads ?? 0);

/** Below this many named prospects after pass 1, a second pass is worth its cost. */
const SECOND_PASS_TARGET = 8;

function qualifyContextOf(deps: OpportunityDeps, context: Context, state: OpportunityState) {
  const now = (deps.clock ?? Date.now)();
  return { brief: context.brief, strategy: state.strategy as ResearchStrategy, competitors: state.competitors ?? [], now, recencyDays: limitsFor(deps).recencyDays, retrievedAt: new Date(now).toISOString() };
}

/** Every source assessed so far, both passes. */
function assessedSources(state: OpportunityState): FoundSource[] {
  return [...(state.done ?? []), ...(state.found ?? [])];
}

/** What qualifies so far, without recording anything (cheap: deterministic rules only). */
function qualifiedSoFar(deps: OpportunityDeps, context: Context, state: OpportunityState): Opportunity[] {
  const qualifyContext = qualifyContextOf(deps, context, state);
  const out: Opportunity[] = [];
  for (const source of assessedSources(state)) {
    const raw = state.assessments?.[source.key] as RawAssessment | { missing: true } | { skipped: true } | undefined;
    if (!raw || "skipped" in raw || "missing" in raw) continue;
    const outcome = qualify(source, raw, qualifyContext);
    if ("opportunity" in outcome) out.push(outcome.opportunity);
  }
  return out;
}

/**
 * Publishes what has qualified so far: the same qualify rules, ranking and
 * deduplication as the final result, applied to every assessment made so
 * far, then saved mid-step. Unassessed or rejected candidates never appear.
 */
async function publishProvisional(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<void> {
  const qualifyContext = qualifyContextOf(deps, context, state);
  const opportunities: Opportunity[] = [];
  const pain: PainEvidence[] = [];
  for (const source of assessedSources(state)) {
    const raw = state.assessments?.[source.key] as RawAssessment | { missing: true } | { skipped: true } | undefined;
    if (!raw || "skipped" in raw || "missing" in raw) continue;
    const outcome = qualify(source, raw, qualifyContext);
    if ("opportunity" in outcome) opportunities.push(outcome.opportunity);
    const problem = painEvidence(source, raw, outcome, qualifyContext);
    if (problem) pain.push(problem);
  }
  const { ranked } = rankOpportunities(opportunities, limitsFor(deps).maxOpportunities);
  const previous = state.provisional;
  if (previous && previous.opportunities.length === ranked.length && previous.pain.length === pain.length) return;
  state.provisional = { at: qualifyContext.retrievedAt, opportunities: ranked, pain: pain.slice(0, 12) };
  await context.checkpoint?.();
}

function secondPassWanted(deps: OpportunityDeps, context: Context, state: OpportunityState): boolean {
  const limits = limitsFor(deps);
  if (limits.secondPassSearches <= 0) return false;
  const usage = state.usage!;
  const searchesLeft = limits.webSearches - usage.firecrawlSearches - usage.exaRequests;
  const readsLeft = limits.scrapes - prospectReadsUsed(usage);
  const callsLeft = limits.llmCalls - usage.llmCalls;
  const customers = qualifiedSoFar(deps, context, state).filter((item) => item.track === "customers").length;
  if (customers >= SECOND_PASS_TARGET) {
    state.passNote = `The first pass found ${customers} named prospects, so no second pass was needed.`;
    return false;
  }
  // A follow-up needs a search, a few reads, and model calls for planning, assessment and the synthesis.
  if (searchesLeft < 1 || readsLeft < 4 || callsLeft < 4) {
    state.passNote = `The first pass found ${customers} named prospects; too little budget was left for a second pass.`;
    return false;
  }
  return true;
}

/** Second-pass search quotas: mostly customers, Exa first, demand only when pass 1 found none. */
function secondPassQuotas(policy: SourcePolicy, searches: number, exa: number, wantDemand: boolean, webUnreliable: boolean) {
  const quotas = {
    customers: { firecrawl_web: 0, exa: 0, hackernews: 0, github: 0 },
    demand: { firecrawl_web: 0, exa: 0, hackernews: 0, github: 0 },
    distribution: { firecrawl_web: 0, exa: 0, hackernews: 0, github: 0 },
  } satisfies Record<ResearchTrack, Record<SourceProvider, number>>;
  const demandSlots = wantDemand && searches >= 2 && (policy.exa.tracks.includes("demand") || policy.firecrawl_web.tracks.includes("demand")) ? 1 : 0;
  let exaLeft = Math.min(exa, searches);
  let webLeft = searches - exaLeft;
  const assign = (track: ResearchTrack, count: number) => {
    for (let index = 0; index < count; index += 1) {
      if (exaLeft > 0 && policy.exa.tracks.includes(track)) {
        quotas[track].exa += 1;
        exaLeft -= 1;
      } else if (webLeft > 0 && policy.firecrawl_web.tracks.includes(track) && !(webUnreliable && track === "demand")) {
        quotas[track].firecrawl_web += 1;
        webLeft -= 1;
      }
    }
  };
  assign("demand", demandSlots);
  assign("customers", searches - demandSlots);
  return quotas;
}

/** Counts of rejection reasons per track, and examples, so the follow-up targets what went wrong. */
function diagnosis(state: OpportunityState, qualified: Opportunity[]): string {
  const rejected = state.rejected ?? [];
  const byTrack = new Map<string, Map<string, number>>();
  for (const item of rejected) {
    const track = byTrack.get(item.track) ?? new Map<string, number>();
    track.set(item.reason, (track.get(item.reason) ?? 0) + 1);
    byTrack.set(item.track, track);
  }
  const lines = [...byTrack.entries()].map(([track, reasons]) => `${track}: ${[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, n]) => `${reason} ${n}`).join(", ")}`);
  const kept = qualified.slice(0, 8).map((item) => `- qualified (${item.track}): ${item.subject.name}: ${item.summary}`);
  const examples = rejected.filter((item) => item.reason !== "opaque_redirect" && item.reason !== "duplicate").slice(-10).map((item) => `- rejected (${item.track}, ${item.reason}): ${item.title ?? item.url}`);
  const ran = (state.plan ?? []).map((item) => `- ${item.track}/${item.provider}: ${item.query}`);
  return [`Rejections by track:\n${lines.join("\n") || "none"}`, `What qualified:\n${kept.join("\n") || "nothing yet"}`, `Examples of rejected candidates:\n${examples.join("\n") || "none"}`, `Queries already run (never repeat them):\n${ran.join("\n")}`].join("\n\n");
}

/**
 * Plans a targeted second pass from what the first pass found and rejected
 * (one model call). Returns false when there is nothing worth searching.
 */
async function refineStep(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  const limits = limitsFor(deps);
  const usage = state.usage!;
  const strategy = state.strategy as ResearchStrategy;
  const policy = policyOf(state);
  const qualified = qualifiedSoFar(deps, context, state);
  const searchesLeft = limits.webSearches - usage.firecrawlSearches - usage.exaRequests;
  const exaLeft = state.exaAvailable ? Math.max(0, limits.exaSearches - usage.exaRequests) : 0;
  const opaque = (state.rejected ?? []).filter((item) => item.reason === "opaque_redirect").length;
  const quotas = secondPassQuotas(policy, searchesLeft, exaLeft, !qualified.some((item) => item.track === "demand"), opaque >= 8);
  let output: z.infer<typeof researchPlanSchema>;
  try {
    output = await callModel(deps, context, state, {
      schema: researchPlanSchema,
      name: "opportunity_refine",
      messages: refineMessages(context.brief, strategy, state.competitors ?? [], quotas, diagnosis(state, qualified)),
      maxOutputTokens: 2_000,
      temperature: 0.3,
      timeoutMs: 30_000,
    });
  } catch (error) {
    if (toAppError(error).code === "budget_exceeded") {
      state.passNote = "The model budget didn't allow a second pass.";
      return false;
    }
    deps.log?.("second pass skipped", { code: toAppError(error).code });
    state.passNote = "The second pass couldn't be planned in this run.";
    return false;
  }
  const already = new Set((state.plan ?? []).map(queryKey));
  const plan = validatePlan(output, { brief: context.brief, strategy, policy, competitors: state.competitors ?? [], quotas, templates: false }).filter((item) => !already.has(queryKey(item)));
  if (plan.length === 0) {
    state.passNote = "No new searches were worth running after the first pass.";
    return false;
  }
  const customers = qualified.filter((item) => item.track === "customers").length;
  state.passNote = `The first pass found ${customers} named prospects, so a second pass ran ${plan.length} targeted ${plan.length === 1 ? "search" : "searches"} based on what it rejected.`;
  state.done = assessedSources(state);
  state.found = [];
  state.plan = [...(state.plan ?? []), ...plan];
  state.pass = 2;
  state.readPhase = "triage";
  state.triaged = {};
  state.reads = {};
  return true;
}

/* ---------------------------------- search -------------------------------- */

const SPEND_OF: Record<SourceProvider, Spend> = { firecrawl_web: "web_search", exa: "exa", hackernews: "hn", github: "github" };
const PROVIDER_NAME: Record<SourceProvider, string> = { firecrawl_web: "web", exa: "Exa", hackernews: "Hacker News", github: "GitHub" };
const queryKey = (item: PlannedQuery) => `${item.provider}|${item.track}|${item.query}`;

/** Returns true when every planned query has an outcome. */
async function searchStep(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  const limits = limitsFor(deps);
  const clock = deps.clock ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const since = Math.floor(clock() / 1000) - limits.recencyDays * 86_400;
  const ttl = getResearchLimits().cacheTtlSeconds;
  state.searched ??= {};
  state.found ??= [];
  const pending = (state.plan ?? []).filter((item) => !state.searched![queryKey(item)]);
  const excludeDomains = [context.brief.domain, ...(state.competitors ?? []).flatMap((item) => (item.domain ? [item.domain] : []))];
  const individuals = individualBuyers(state.strategy!);

  const run = async (item: PlannedQuery) => {
    if (timeLeft(deps) < RESERVE_MS) return;
    const spend = SPEND_OF[item.provider];
    const limit = needsPageRead(item.provider) ? limits.webResultsPerQuery : limits.structuredResultsPerQuery;
    const tbs = item.provider === "firecrawl_web" ? webTimeFilter(item.track) : undefined;
    // The date bucket keeps cached structured results from silently going stale.
    const cacheKey = `opp:search:v2:${hash(`${item.provider}|${item.query}|${limit}|${tbs ?? ""}|${new Date(since * 1000).toISOString().slice(0, 10)}`)}`;
    const cachedSources = deps.bypassCache ? null : z.array(foundSourceSchema).safeParse(await deps.store.getCached(cacheKey));
    if (cachedSources?.success) {
      state.usage!.cacheHits += 1;
      state.found!.push(...cachedSources.data.map((source) => ({ ...source, track: item.track, angle: item.angle, segment: item.segment, query: item.query })));
      state.searched![queryKey(item)] = "ok";
      return;
    }
    const search: ProviderSearch = { query: item.query, track: item.track, angle: item.angle, segment: item.segment, limit, sinceEpochSeconds: since, timeoutMs: SEARCH_TIMEOUT_MS };
    const attempt = async (timeFilter: string | undefined = tbs) => {
      // Reserved before the request: failures and retries use budget too.
      if (!(await reserve(deps, context, state, spend))) throw new AppError("budget_exceeded", `${item.provider} request limit reached`);
      return item.provider === "hackernews"
        ? searchHackerNews(search, { fetch: deps.fetch })
        : item.provider === "github"
          ? item.track === "customers" ? searchGithubRepos(search, { fetch: deps.fetch, now: clock() }) : searchGithubIssues(search, { fetch: deps.fetch })
          : item.provider === "exa"
            ? searchExa(exaRequest(item, search, excludeDomains, individuals, state), { fetch: deps.fetch, apiKey: deps.exaApiKey })
            : searchWebSources({ ...search, tbs: timeFilter, excludeDomains }, { searchWeb: deps.searchWeb, resolveRedirect: deps.resolveRedirect });
    };
    try {
      let results: FoundSource[];
      try {
        results = await attempt();
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code !== "provider_busy") throw appError;
        await sleep(Math.min((appError.retryAfterSeconds ?? 5) * 1000, MAX_BACKOFF_MS));
        results = await attempt();
      }
      // Web search sometimes returns a whole page of encoded redirect links that
      // can't be verified, mostly when a time filter is set. Ask once more without
      // it (a second, budgeted search); staleness is still judged from each page's own date.
      const opaque = results.filter((source) => source.meta.opaque).length;
      if (item.provider === "firecrawl_web" && results.length > 0 && opaque * 2 >= results.length && timeLeft(deps) > RESERVE_MS * 2) {
        providerStat(state, item.provider, { requests: 1, results: results.length });
        const again = await attempt(undefined).catch(() => null);
        if (again && again.filter((source) => source.meta.opaque).length < opaque) results = again;
      }
      providerStat(state, item.provider, { requests: 1, results: results.length });
      const trimmed = results.map((source) => ({ ...source, body: source.body ? source.body.slice(0, STORED_BODY_CHARS) : null }));
      state.found!.push(...trimmed);
      state.searched![queryKey(item)] = "ok";
      // Exa results are kept only briefly (see the terms note in providers.ts).
      if (!deps.bypassCache) await deps.store.putCached(cacheKey, trimmed, item.provider === "exa" ? Math.min(ttl, limits.exaCacheSeconds) : ttl);
    } catch (error) {
      const appError = toAppError(error);
      state.searched![queryKey(item)] = appError.code === "budget_exceeded" ? "skipped" : "failed";
      if (appError.code === "budget_exceeded") {
        addLimitation(state, "The research budget stopped some searches.");
        return;
      }
      providerStat(state, item.provider, { requests: 1, failed: 1 });
      if (appError.code === "config_missing" && item.provider === "firecrawl_web") addLimitation(state, "Web search isn't configured, so only structured sources were searched.");
      else if (appError.code === "config_missing" && item.provider === "exa") addLimitation(state, "Exa rejected its API key, so its company searches were skipped.");
      else addLimitation(state, `Some ${PROVIDER_NAME[item.provider]} searches failed or timed out, so results are incomplete.`);
    }
  };

  // Firecrawl's free plan allows 2 concurrent requests; GitHub's unauthenticated search allows 10/minute.
  const byProvider = (provider: SourceProvider) => pending.filter((item) => item.provider === provider);
  const lane = async (items: PlannedQuery[], width: number) => {
    for (let index = 0; index < items.length; index += width) {
      if (timeLeft(deps) < RESERVE_MS) return;
      await Promise.all(items.slice(index, index + width).map(run));
    }
  };
  await Promise.all([lane(byProvider("firecrawl_web"), 2), lane(byProvider("exa"), 2), lane(byProvider("hackernews"), 2), lane(byProvider("github"), 1)]);

  const done = (state.plan ?? []).every((item) => state.searched![queryKey(item)]);
  if (!done) return false;
  const outcomes = Object.values(state.searched);
  if (outcomes.length > 0 && !outcomes.includes("ok") && outcomes.includes("failed")) {
    // Nothing to work with: forget the failures so the retry searches again.
    state.searched = {};
    state.found = [];
    throw new AppError("provider_busy", "Every search failed");
  }
  screenAll(deps, context, state);
  return true;
}

/**
 * How an Exa search is shaped. Businesses: company homepages. Individuals:
 * alternately people's own sites ("personal site") and their posts on
 * publishing platforms, so one kind of source can't crowd out the other.
 * Discussions and channels: plain semantic search.
 */
function exaRequest(item: PlannedQuery, search: ProviderSearch, excludeDomains: string[], individuals: boolean, state: OpportunityState) {
  if (item.track !== "customers") return { ...search, excludeDomains };
  if (!individuals) return { ...search, excludeDomains, category: "company" as const };
  const earlier = (state.plan ?? []).filter((other) => other.provider === "exa" && other.track === "customers");
  const position = earlier.findIndex((other) => other.query === item.query);
  return position % 2 === 0 ? { ...search, excludeDomains, category: "personal site" as const } : { ...search, excludeDomains, includeDomains: PUBLISHING_DOMAINS };
}

/** Dedupes and applies the free deterministic screen; survivors are ordered by priority. */
function screenAll(deps: OpportunityDeps, context: Context, state: OpportunityState) {
  const { sources, duplicates } = dedupeSources(state.found ?? []);
  const second = state.pass === 2;
  const add = (before: number | undefined, value: number) => (second ? (before ?? 0) + value : value);
  // Pass 2 never re-reads or re-assesses what pass 1 already handled.
  const earlier = new Set((state.done ?? []).map((source) => source.key));
  const earlierOwners = new Set((state.done ?? []).filter((source) => source.track === "customers" && source.meta.pageDomain).map((source) => ownerKey(source.url) ?? source.meta.pageDomain!));
  state.duplicates = add(state.duplicates, duplicates);
  state.discovered = add(state.discovered, sources.length);
  state.usage!.duplicatesAvoided += duplicates;
  const screen = screenContext(deps, context, state);
  const survivors: Array<{ source: FoundSource; score: number }> = [];
  const byTrack: Partial<Record<ResearchTrack, number>> = second ? { ...(state.candidatesByTrack ?? {}) } : {};
  for (const source of sources) {
    byTrack[source.track] = (byTrack[source.track] ?? 0) + 1;
    if (earlier.has(source.key) || (source.track === "customers" && source.meta.pageDomain && earlierOwners.has(ownerKey(source.url) ?? source.meta.pageDomain))) {
      addRejected(state, reject(source, "duplicate", "Already assessed in the first pass."));
      continue;
    }
    const rejected = screenCandidate(source, screen);
    if (rejected) addRejected(state, rejected);
    else survivors.push({ source, score: priority(source, screen) });
  }
  survivors.sort((a, b) => b.score - a.score);
  // One candidate per company on the customers track, whichever provider and page found it:
  // the same business from web search and Exa would otherwise cost two reads and two assessments.
  const companies = new Set<string>();
  const kept = survivors.filter(({ source }) => {
    if (source.track !== "customers" || !needsPageRead(source.provider) || !source.meta.pageDomain) return true;
    // Two writers on one publishing platform are two people; one company's pages are one prospect.
    const owner = ownerKey(source.url) ?? source.meta.pageDomain;
    if (!companies.has(owner)) {
      companies.add(owner);
      return true;
    }
    addRejected(state, reject(source, "duplicate", "Same company as another candidate (same website)."));
    return false;
  });
  state.candidatesByTrack = byTrack;
  // Repeats of pass-1 candidates are screened out for free, like any other duplicate.
  state.screenedOut = add(state.screenedOut, sources.length - kept.length);
  state.found = kept.map((item) => item.source);
  state.triaged = {};
}

/**
 * Round-robin across tracks, keeping each track's priority order. With
 * weights, a track takes that many turns per round: named prospects are the
 * product's core, so they get two reads for every demand or channel read,
 * and a track with nothing left hands its turns to the others.
 */
function interleave(sources: FoundSource[], weights: Record<ResearchTrack, number> = { customers: 1, demand: 1, distribution: 1 }): FoundSource[] {
  const queues = RESEARCH_TRACKS.map((track) => ({ track, items: sources.filter((source) => source.track === track) }));
  const out: FoundSource[] = [];
  const position = new Map<ResearchTrack, number>();
  while (queues.some(({ track, items }) => (position.get(track) ?? 0) < items.length)) {
    for (const { track, items } of queues) {
      for (let turn = 0; turn < weights[track]; turn += 1) {
        const index = position.get(track) ?? 0;
        if (index >= items.length) break;
        out.push(items[index]);
        position.set(track, index + 1);
      }
    }
  }
  return out;
}

const READ_WEIGHTS: Record<ResearchTrack, number> = { customers: 2, demand: 1, distribution: 1 };

/* ---------------------------------- triage -------------------------------- */

const candidateId = (index: number) => `C${index + 1}`;

/** Returns true when triage is finished (or skipped). */
async function triageStep(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  const limits = limitsFor(deps);
  state.triaged ??= {};
  const ordered = interleave(state.found ?? []);
  const capacity = Math.min(limits.triageCandidates, ordered.length);
  // With a single assessment batch or less, triage would cost as much as it saves.
  if (capacity <= ASSESS_BATCH) return true;
  const pool = ordered.slice(0, capacity);
  while (true) {
    const pending = pool.filter((source) => !state.triaged![source.key]);
    if (pending.length === 0) return true;
    if (timeLeft(deps) < RESERVE_MS) return false;
    // Leave enough model calls for at least two assessment batches.
    if (limits.llmCalls - state.usage!.llmCalls <= 3) {
      addLimitation(state, "The model budget didn't allow screening every candidate; unscreened ones were kept in priority order.");
      for (const source of pending) state.triaged![source.key] = "unscreened";
      return true;
    }
    const batch = pending.slice(0, TRIAGE_BATCH).map((source, index) => ({ id: candidateId(index), source }));
    let output: z.infer<typeof triageSchema>;
    try {
      output = await callModel(deps, context, state, {
        schema: triageSchema,
        name: "candidate_triage",
        messages: triageMessages(context.brief, state.strategy!, batch),
        maxOutputTokens: 2_500,
        temperature: 0,
        timeoutMs: 30_000,
      });
    } catch (error) {
      // The dollar budget can run out before the call count does (2026-12-13 Ratel benchmark,
      // second pass): keep what was already verified instead of failing the run.
      if (toAppError(error).code !== "budget_exceeded") throw error;
      addLimitation(state, "The model budget didn't allow screening every candidate; unscreened ones were kept in priority order.");
      for (const source of pending) state.triaged![source.key] = "unscreened";
      return true;
    }
    for (const item of batch) {
      const verdict = output.verdicts.find((entry) => entry.id.trim().toUpperCase() === item.id);
      state.triaged[item.source.key] = verdict?.role ?? "unanswered";
    }
  }
}

/** Applies triage verdicts and picks what fits the read and assessment budgets. */
function selectForAssessment(deps: OpportunityDeps, state: OpportunityState) {
  const limits = limitsFor(deps);
  const kept: FoundSource[] = [];
  let triagedOut = 0;
  for (const source of state.found ?? []) {
    const role = state.triaged?.[source.key];
    const reason = triageRemoves(role, source) ? TRIAGE_REJECTION[role as keyof typeof TRIAGE_REJECTION] : null;
    if (reason) {
      triagedOut += 1;
      addRejected(state, reject(source, reason, "Screened out from its search result before reading."));
    } else kept.push(source);
  }
  const second = state.pass === 2;
  state.triagedOut = second ? (state.triagedOut ?? 0) + triagedOut : triagedOut;
  const alreadyAssessed = (state.done ?? []).length;
  // Pass 1 leaves model calls for the follow-up plan, its assessment and the synthesis when a second pass is possible.
  const held = !second && heldForSecondPass(limits).searches > 0;
  // The team-page step for named decision-makers keeps its own reads and one model call, so
  // prospect reading can't starve it (it found no budget in the 2026-12-13 SendURL benchmark).
  const peopleReads = (state.plan ?? []).some((item) => item.track === "customers") ? DECISION_MAKER_LOOKUPS : 0;
  const callsKept = (held ? 4 : 1) + (peopleReads > 0 ? 1 : 0);
  const assessCapacity = Math.min(limits.sourcesAssessed - alreadyAssessed, Math.max(0, limits.llmCalls - callsKept - state.usage!.llmCalls) * ASSESS_BATCH);
  const readsLeft = Math.max(0, limits.scrapes - prospectReadsUsed(state.usage!) - peopleReads);
  // Pass 1 keeps about a quarter of the prospect reads for a second pass.
  let readBudget = held ? readsLeft - Math.floor(limits.scrapes / 4) : readsLeft;
  const selected: FoundSource[] = [];
  let notAssessed = 0;
  for (const source of interleave(kept, READ_WEIGHTS)) {
    const needsRead = needsPageRead(source.provider);
    if (selected.length >= assessCapacity || (needsRead && readBudget <= 0)) {
      notAssessed += 1;
      addRejected(state, reject(source, "not_assessed", needsRead && readBudget <= 0 ? "Over the page-reading budget for this run." : "Over the assessment budget for this run."));
      continue;
    }
    if (needsRead) readBudget -= 1;
    selected.push(source);
  }
  state.eligibleNotAssessed = second ? (state.eligibleNotAssessed ?? 0) + notAssessed : notAssessed;
  state.found = selected;
  state.selected = selected.map((source) => source.key);
  state.reads = {};
}

/* ---------------------------------- read ---------------------------------- */

async function readStep(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  state.reads ??= {};
  state.readRetries ??= {};
  if (!(await checkRepositories(deps, context, state))) return false;
  const pending = (state.found ?? []).filter((source) => needsPageRead(source.provider) && !state.reads![source.key]);
  let throttled = false;

  const read = async (source: FoundSource) => {
    if (timeLeft(deps) < RESERVE_MS) return;
    try {
      const outcome = await readPage(deps, context, state, source.url);
      if (!("page" in outcome)) {
        state.reads![source.key] = outcome.status;
        return;
      }
      const page = outcome.page;
      let finalDomain = "";
      try {
        finalDomain = registrableDomain(new URL(page.url).hostname);
      } catch {
        finalDomain = "";
      }
      if (!source.meta.pageDomain || finalDomain !== source.meta.pageDomain) {
        state.reads![source.key] = "off_site";
        return;
      }
      if (looksAddressedToAi(page.content)) {
        state.reads![source.key] = "injection";
        return;
      }
      source.body = page.content;
      source.title = page.title ?? source.title;
      // Only the page's own metadata counts as a publication date.
      source.publishedAt = page.publishedTime;
      if (page.siteName) source.meta.siteName = page.siteName.slice(0, 120);
      const route = findContactRoute({ url: page.url, links: page.links, content: page.content }, finalDomain);
      if (route) source.meta.contactRoute = route;
      const team = teamPageLink(page.url, page.links, finalDomain);
      if (team) source.meta.teamPage = team;
      const profiles = profilesFromPage(page.url, page.links);
      if (profiles.length) source.meta.profiles = profiles.map((item) => ({ ...item, via: isPublishingPlatform(page.url) ? "source_page" as const : "own_site" as const }));
      state.reads![source.key] = "ok";
    } catch (error) {
      const appError = toAppError(error);
      if (appError.code === "provider_busy") {
        const retries = (state.readRetries![source.key] ?? 0) + 1;
        state.readRetries![source.key] = retries;
        if (retries >= 2) state.reads![source.key] = "failed";
        throttled = true;
        await sleep(Math.min((appError.retryAfterSeconds ?? 6) * 1000, MAX_BACKOFF_MS));
        return;
      }
      state.reads![source.key] = "failed";
    }
  };

  const width = limitsFor(deps).readConcurrency;
  for (let index = 0; index < pending.length; index += width) {
    if (timeLeft(deps) < RESERVE_MS) break;
    // While Firecrawl cools down, wait in short slices: a throttle is not a failed page.
    const cooling = firecrawlCooling(deps);
    if (cooling > 0) {
      if (timeLeft(deps) < Math.min(cooling, MAX_BACKOFF_MS) + RESERVE_MS) break;
      await sleep(Math.min(cooling, MAX_BACKOFF_MS));
      if (firecrawlCooling(deps) > 0) break;
    }
    await Promise.all(pending.slice(index, index + width).map(read));
    if (throttled) break;
  }
  const done = (state.found ?? []).every((source) => !needsPageRead(source.provider) || state.reads![source.key]);
  if (!done) return false;

  const READ_REJECTION: Record<string, RejectionReason> = { failed: "fetch_failed", unsafe: "unsafe_url", off_site: "fetch_failed", empty: "insufficient_evidence", injection: "prompt_injection", skipped: "not_assessed" };
  const kept: FoundSource[] = [];
  for (const source of state.found ?? []) {
    const status = needsPageRead(source.provider) ? state.reads[source.key] : "ok";
    if (status === "ok") kept.push(source);
    else addRejected(state, reject(source, READ_REJECTION[status] ?? "fetch_failed", status === "off_site" ? "Redirected to another site." : status === "skipped" ? "The page-reading budget ran out." : status === "empty" ? "The page had too little text to quote." : null));
  }
  if (Object.values(state.reads).includes("failed")) addLimitation(state, "Some pages couldn't be read, so they weren't assessed.");
  state.found = kept;
  state.fetched = state.pass === 2 ? (state.fetched ?? 0) + kept.length : kept.length;
  return true;
}

/**
 * An issue only matters if the project has users. Before any model time is
 * spent, each GitHub candidate's repository is looked up (free, from the
 * GitHub request pool, in priority order). Exercises, templates, forks,
 * archived or abandoned repositories and ones with too few stars are
 * rejected; candidates the budget can't check are not assessed.
 */
async function checkRepositories(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  state.repoChecks ??= {};
  // Repository search results already carry the repository's facts (checked when found).
  const github = (state.found ?? []).filter((source) => source.provider === "github" && source.meta.repository && !source.meta.repo);
  if (github.length === 0) return true;
  const now = (deps.clock ?? Date.now)();
  for (const source of github) {
    const repository = source.meta.repository!;
    if (state.repoChecks[repository]) continue;
    if (timeLeft(deps) < RESERVE_MS) return false;
    const cacheKey = `opp:repo:v1:${repository.toLowerCase()}`;
    const cached = z.object({ ok: z.boolean(), stars: z.number(), reason: z.string().nullable() }).safeParse(await deps.store.getCached(cacheKey));
    if (cached.success) {
      state.usage!.cacheHits += 1;
      state.repoChecks[repository] = cached.data;
      continue;
    }
    if (!(await reserve(deps, context, state, "repo_check"))) {
      state.repoChecks[repository] = { ok: false, stars: 0, reason: null };
      continue;
    }
    try {
      const quality = await checkGithubRepo(repository, now, { fetch: deps.fetch });
      const record = { ok: quality.ok, stars: quality.stars, reason: quality.ok ? null : quality.reason };
      state.repoChecks[repository] = record;
      await deps.store.putCached(cacheKey, record, getResearchLimits().cacheTtlSeconds);
    } catch {
      state.repoChecks[repository] = { ok: false, stars: 0, reason: "The repository couldn't be looked up." };
    }
  }
  const kept: FoundSource[] = [];
  let removed = 0;
  for (const source of state.found ?? []) {
    const check = source.provider === "github" && source.meta.repository && !source.meta.repo ? state.repoChecks[source.meta.repository] : null;
    if (!check) kept.push(source);
    else if (check.ok) {
      source.meta.repo = { stars: check.stars, checked: true };
      kept.push(source);
    } else {
      removed += 1;
      if (check.reason === null) addRejected(state, reject(source, "not_assessed", "The repository couldn't be checked within the GitHub request budget."));
      else addRejected(state, reject(source, "inactive_project", check.reason));
    }
  }
  state.found = kept;
  state.repositoriesRejected = (state.repositoriesRejected ?? 0) + removed;
  return true;
}

/* ---------------------------------- assess -------------------------------- */

const sourceId = (index: number) => `R${index + 1}`;

/** Assesses batches while time and the model budget allow. Returns true when nothing is left to assess. */
async function assessStep(deps: OpportunityDeps, context: Context, state: OpportunityState, only: (source: FoundSource) => boolean = () => true): Promise<boolean> {
  const limits = limitsFor(deps);
  state.assessments ??= {};
  const sources = state.found ?? [];
  let pending = sources.map((source, index) => ({ id: sourceId(index), source })).filter((item) => !state.assessments![item.source.key] && only(item.source));
  // Two batches at once: assessment is the slowest model work, and batches are independent.
  const ASSESS_CONCURRENCY = 2;
  while (pending.length > 0) {
    if (Object.keys(state.assessments).length > 0 && timeLeft(deps) < ASSESS_RESERVE_MS) return false;
    // One model call stays reserved for the market synthesis.
    if (!canSpend(state.usage!, { ...limits, llmCalls: limits.llmCalls - 1 }, "llm")) {
      addLimitation(state, "The model budget ran out before every selected source was assessed.");
      for (const item of pending) state.assessments[item.source.key] = { skipped: true };
      return true;
    }
    const spare = Math.max(1, limits.llmCalls - 1 - state.usage!.llmCalls);
    const batches = Array.from({ length: Math.min(ASSESS_CONCURRENCY, spare) }, (_, index) => pending.slice(index * ASSESS_BATCH, (index + 1) * ASSESS_BATCH)).filter((batch) => batch.length > 0);
    const outcomes = await Promise.allSettled(batches.map((batch) =>
      callModel<{ assessments: RawAssessment[] }>(deps, context, state, {
        schema: assessmentSchema,
        name: "opportunity_assessment",
        messages: assessmentMessages(context.brief, state.strategy!, state.competitors ?? [], batch),
        maxOutputTokens: 9_000,
        temperature: 0.1,
        timeoutMs: 50_000,
      }),
    ));
    let budgetOut = false;
    for (const [index, outcome] of outcomes.entries()) {
      const batch = batches[index];
      if (outcome.status === "rejected") {
        if (toAppError(outcome.reason).code !== "budget_exceeded") throw outcome.reason;
        budgetOut = true;
        continue;
      }
      for (const item of batch) {
        state.assessments[item.source.key] = outcome.value.assessments.find((assessment) => assessment.sourceId.trim().toUpperCase() === item.id) ?? { missing: true };
      }
    }
    pending = pending.filter((item) => !state.assessments![item.source.key]);
    await publishProvisional(deps, context, state);
    if (budgetOut) {
      addLimitation(state, "The model budget ran out before every selected source was assessed.");
      for (const item of pending) state.assessments[item.source.key] = { skipped: true };
      return true;
    }
  }
  return true;
}

/* ---------------------------------- people -------------------------------- */

const HN_PROFILE_LOOKUPS = 20;
const PEOPLE_RELATIONS = new Set(["person_with_need", "individual_fit"]);

/**
 * For Hacker News authors who may qualify, reads the links they published in
 * their own profile "about" (official API, free). Never fails the run.
 * Returns false when the step should continue in another request.
 */
async function enrichPeople(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<boolean> {
  const targets = assessedSources(state).filter((source) => {
    const raw = state.assessments?.[source.key] as RawAssessment | undefined;
    return source.provider === "hackernews" && source.author && !source.meta.profiles && raw && typeof raw === "object" && "relation" in raw && PEOPLE_RELATIONS.has(raw.relation);
  });
  const users = [...new Set(targets.map((source) => source.author!))].slice(0, HN_PROFILE_LOOKUPS);
  const found = new Map<string, Array<{ kind: (typeof PROFILE_KINDS)[number]; url: string }>>();
  for (let index = 0; index < users.length; index += 4) {
    if (timeLeft(deps) < RESERVE_MS) return false;
    await Promise.all(users.slice(index, index + 4).map(async (user) => {
      const cacheKey = `opp:hnuser:v1:${user.toLowerCase()}`;
      const cached = z.array(z.object({ kind: z.enum(PROFILE_KINDS), url: z.string() })).safeParse(await deps.store.getCached(cacheKey));
      if (cached.success) {
        state.usage!.cacheHits += 1;
        found.set(user, cached.data);
        return;
      }
      try {
        const profiles = profilesFromHnAbout(await fetchHnAbout(user, { fetch: deps.fetch }));
        found.set(user, profiles);
        await deps.store.putCached(cacheKey, profiles, getResearchLimits().cacheTtlSeconds);
      } catch {
        found.set(user, []);
      }
    }));
  }
  for (const source of targets) {
    const own = { kind: "hackernews" as const, url: `https://news.ycombinator.com/user?id=${encodeURIComponent(source.author!)}`, via: "provider_api" as const };
    source.meta.profiles = [own, ...(found.get(source.author!) ?? []).map((item) => ({ ...item, via: "provider_api" as const }))].slice(0, 6);
  }
  void context;
  return true;
}

/** Companies whose team page is read for named decision-makers. */
const DECISION_MAKER_LOOKUPS = 3;

/**
 * For the strongest qualified companies with no named person yet, reads the
 * team, about or leadership page their own site links to and asks the model
 * who it names. Every name, role and quote is checked against that page's
 * text; nothing is guessed. A company with no verifiable person keeps its
 * suggested role. Spends from the same read and model budgets as the rest.
 */
async function findDecisionMakers(deps: OpportunityDeps, context: Context, state: OpportunityState): Promise<void> {
  const limits = limitsFor(deps);
  const now = (deps.clock ?? Date.now)();
  const qualifyContext = { brief: context.brief, strategy: state.strategy as ResearchStrategy, competitors: state.competitors ?? [], now, recencyDays: limits.recencyDays, retrievedAt: new Date(now).toISOString() };
  const bySource = new Map<Opportunity, FoundSource>();
  for (const source of assessedSources(state)) {
    const raw = state.assessments?.[source.key];
    if (!source.meta.teamPage || source.meta.teamPeople || !raw || typeof raw !== "object" || !("relation" in raw) || raw.relation !== "customer_company") continue;
    const outcome = qualify(source, raw as RawAssessment, qualifyContext);
    if ("rejected" in outcome || !outcome.opportunity.prospect?.website || outcome.opportunity.prospect.people.length > 0) continue;
    bySource.set(outcome.opportunity, source);
  }
  // The same order the founder sees: strongest first, one per company.
  const { ranked } = rankOpportunities([...bySource.keys()], limits.maxOpportunities);
  const seen = new Set<string>();
  const targets = ranked.flatMap((item) => {
    const source = bySource.get(item);
    if (!source || seen.has(source.meta.teamPage!)) return [];
    seen.add(source.meta.teamPage!);
    return [source];
  }).slice(0, DECISION_MAKER_LOOKUPS);
  if (targets.length === 0 || timeLeft(deps) < ASSESS_RESERVE_MS) return;
  const pages: Array<{ source: FoundSource; url: string; content: string }> = [];
  await Promise.all(targets.map(async (source) => {
    try {
      const outcome = await readAfterThrottle(deps, context, state, source.meta.teamPage!, "prospect");
      if (!outcome || !("page" in outcome)) return;
      if (registrableDomain(new URL(outcome.page.url).hostname) !== source.meta.pageDomain || looksAddressedToAi(outcome.page.content)) return;
      pages.push({ source, url: outcome.page.url, content: outcome.page.content });
    } catch {
      // A team page that can't be read leaves the company with its suggested role.
    }
  }));
  if (pages.length === 0) {
    addLimitation(state, "Team pages of the top companies couldn't be read, so no named decision-makers were added.");
    return;
  }
  if (!canSpend(state.usage!, limits, "llm") || timeLeft(deps) < RESERVE_MS) return;
  try {
    const found = await callModel<z.infer<typeof teamPeopleSchema>>(deps, context, state, {
      schema: teamPeopleSchema,
      name: "team_people",
      messages: teamPeopleMessages(state.strategy as ResearchStrategy, pages.map((page, index) => ({ id: `T${index + 1}`, organisation: page.source.meta.siteName ?? page.source.title ?? "", url: page.url, content: page.content }))),
      maxOutputTokens: 1_500,
      temperature: 0,
      timeoutMs: 30_000,
    });
    for (const [index, page] of pages.entries()) {
      const people = verifyTeamPeople(found.people.filter((person) => person.pageId.trim().toUpperCase() === `T${index + 1}`), page);
      page.source.meta.teamPeople = people;
    }
  } catch (error) {
    if (toAppError(error).code !== "budget_exceeded") addLimitation(state, "Named decision-makers couldn't be extracted from team pages this time.");
  }
}

/* ---------------------------------- finalise ------------------------------ */

function finalise(deps: OpportunityDeps, context: Context, state: OpportunityState): { research: OpportunityResearch; pain: PainEvidence[] } {
  const limits = limitsFor(deps);
  const now = (deps.clock ?? Date.now)();
  const retrievedAt = new Date(now).toISOString();
  const strategy = state.strategy as ResearchStrategy;
  const qualifyContext = { brief: context.brief, strategy, competitors: state.competitors ?? [], now, recencyDays: limits.recencyDays, retrievedAt };

  const opportunities: Opportunity[] = [];
  const pain: PainEvidence[] = [];
  let assessed = 0;
  const assessedByTrack: Partial<Record<ResearchTrack, number>> = {};
  if (state.passNote) addLimitation(state, state.passNote);
  for (const source of assessedSources(state)) {
    const raw = state.assessments?.[source.key] as RawAssessment | { missing: true } | { skipped: true } | undefined;
    if (raw && "skipped" in raw) {
      addRejected(state, reject(source, "not_assessed", "The model budget ran out."));
      continue;
    }
    assessed += 1;
    assessedByTrack[source.track] = (assessedByTrack[source.track] ?? 0) + 1;
    const assessment = raw && !("missing" in raw) ? raw : undefined;
    const outcome = qualify(source, assessment, qualifyContext);
    if ("rejected" in outcome) addRejected(state, outcome.rejected);
    else opportunities.push(outcome.opportunity);
    const problem = painEvidence(source, assessment, outcome, qualifyContext);
    if (problem) pain.push(problem);
  }
  const { ranked, duplicates, overflow } = rankOpportunities(opportunities, limits.maxOpportunities);
  for (const item of duplicates) {
    addRejected(state, { url: item.evidence[0].url, title: item.evidence[0].title, provider: item.discoveredVia.provider, track: item.track, reason: "duplicate", detail: `Same ${item.subject.kind} as a stronger result.` });
  }
  for (const item of overflow) {
    addRejected(state, { url: item.evidence[0].url, title: item.evidence[0].title, provider: item.discoveredVia.provider, track: item.track, reason: "not_assessed", detail: "Beyond the per-track result limit." });
  }

  const tracksPlanned = new Set((state.plan ?? []).map((item) => item.track));
  for (const track of RESEARCH_TRACKS) {
    if (tracksPlanned.has(track) && !ranked.some((item) => item.track === track)) {
      addLimitation(state, `No ${track === "customers" ? "named prospect" : track === "demand" ? "active demand" : "distribution"} result met the evidence bar. That is a finding, not an error.`);
    }
  }
  if (ranked.some((item) => item.track === "demand") && !ranked.some((item) => item.demand?.buyingIntent === "stated")) {
    addLimitation(state, "No one in these sources said they would pay. Demand signals are not purchase intent.");
  }
  if (ranked.some((item) => item.track === "customers")) addLimitation(state, "Named prospects show a relevant workflow, not demand: none of them asked for this product.");

  const counts = (state.rejectionCounts ?? {}) as Partial<Record<RejectionReason, number>>;
  const searched = Object.entries(state.searched ?? {});
  const failedSearches = searched.filter(([, outcome]) => outcome === "failed").length;
  const byLabel: OpportunityResearch["metrics"]["byLabel"] = {};
  for (const item of ranked) byLabel[item.label] = (byLabel[item.label] ?? 0) + 1;
  const byTrack: OpportunityResearch["metrics"]["byTrack"] = {};
  for (const track of RESEARCH_TRACKS) {
    const queries = (state.plan ?? []).filter((item) => item.track === track).length;
    if (!queries) continue;
    byTrack[track] = { queries, candidates: state.candidatesByTrack?.[track] ?? 0, assessed: assessedByTrack[track] ?? 0, qualified: ranked.filter((item) => item.track === track).length };
  }

  const research: OpportunityResearch = {
    version: OPPORTUNITY_SCHEMA_VERSION,
    generatedAt: retrievedAt,
    completeness: failedSearches > 0 || (state.limitations ?? []).some((text) => /budget|couldn't|failed|in time/i.test(text)) ? "partial" : "complete",
    productSummary: {
      name: context.brief.name,
      category: context.brief.category,
      capabilities: context.brief.capabilities.map((item) => item.text).slice(0, 16),
      founderContextUsed: context.brief.founderContextUsed,
    },
    strategy,
    competitors: state.competitors ?? [],
    substitutes: state.substitutes ?? [],
    plan: state.plan ?? [],
    opportunities: ranked,
    rejected: (state.rejected ?? []).slice(0, 200),
    metrics: {
      queries: searched.filter(([, outcome]) => outcome !== "skipped").length,
      candidatesDiscovered: state.discovered ?? 0,
      screenedOut: state.screenedOut ?? 0,
      triagedOut: state.triagedOut ?? 0,
      assessed,
      eligibleNotAssessed: state.eligibleNotAssessed ?? 0,
      repositoriesRejected: state.repositoriesRejected ?? 0,
      sourcesFetched: state.fetched ?? 0,
      verifiedEvidence: ranked.reduce((sum, item) => sum + item.evidence.length, 0),
      qualifiedOpportunities: ranked.length,
      duplicatesRejected: (state.duplicates ?? 0) + (counts.duplicate ?? 0),
      byTrack,
      byLabel,
      rejectionReasons: counts,
      byProvider: state.providers ?? {},
      durationMs: Math.max(0, now - (state.startedAtMs ?? now)),
    },
    usage: state.usage as ResearchUsage,
    limitations: state.limitations ?? [],
  };
  return { research: opportunityResearchSchema.parse(research), pain };
}

/* ----------------------------------------------------------------------------
 * View: what the browser sees (no source bodies, no provider errors)
 * ------------------------------------------------------------------------- */

export const PHASE_LABELS = {
  // The same words as the research progress list (RESEARCH_STAGES), so every view agrees.
  strategy: "Understanding your product and who buys it",
  competitors: "Checking competitors and their pricing",
  plan: "Discovering relevant sources",
  search: "Discovering relevant sources",
  triage: "Reading and verifying sources",
  read: "Reading and verifying sources",
  assess: "Reading and verifying sources",
  market: "Preparing recommendations",
  done: "Complete",
} as const;

export type OpportunityView = {
  status: ResearchRun["status"];
  phase: keyof typeof PHASE_LABELS;
  startedAt: string;
  updatedAt: string;
  progress: { competitors: number; queriesPlanned: number; queriesRun: number; sourcesFound: number; sourcesToRead: number; sourcesRead: number; sourcesAssessed: number; sourcesSelected: number };
  result: OpportunityResearch | null;
  /** What earlier steps already verified, while the run continues. Null once complete. */
  live: {
    strategy: ResearchStrategy | null;
    developerAudience: boolean;
    competitors: Competitor[];
    substitutes: string[];
    /** Findings that already passed every rule while the run continues (the final result may add, re-rank or merge). */
    findings: Opportunity[];
    /** Verified first-hand problem reports so far: pain evidence, not demand. */
    pain: PainEvidence[];
  } | null;
  /** A worker holds the run right now. */
  working: boolean;
  error: { code: string; title: string; message: string; retryable: boolean } | null;
};

export function toOpportunityView(run: ResearchRun): OpportunityView {
  const state = viewState(run.state);
  const result = run.status === "completed" ? opportunityResearchSchema.safeParse(run.result) : null;
  // While a restarted run works (or after it fails), the previous findings stay visible.
  const previous = run.status === "completed" ? null : previousResult(state.previous);
  const outdated = run.status === "completed" && !result?.success && (run.result as { version?: unknown } | null)?.version !== OPPORTUNITY_SCHEMA_VERSION;
  const phase: OpportunityView["phase"] = run.step === "plan" ? (state.phase ?? "strategy") : run.step === "read" ? (state.readPhase === "read" ? "read" : "triage") : run.step === "assess" && state.assessDone ? "market" : run.step;
  const found = state.found ?? [];
  return {
    status: run.status === "completed" && !result?.success ? "failed" : run.status,
    phase,
    startedAt: run.createdAt,
    updatedAt: run.updatedAt,
    progress: {
      competitors: state.competitors?.length ?? 0,
      queriesPlanned: state.plan?.length ?? 0,
      queriesRun: Object.keys(state.searched ?? {}).length,
      sourcesFound: state.discovered ?? found.length,
      sourcesSelected: state.selected?.length ?? 0,
      sourcesToRead: found.filter((source) => needsPageRead(source.provider)).length,
      sourcesRead: Object.values(state.reads ?? {}).filter((status) => status === "ok").length,
      sourcesAssessed: Object.keys(state.assessments ?? {}).length,
    },
    result: result?.success ? result.data : previous,
    live: run.status === "completed" ? null : {
      strategy: state.strategy ?? null,
      developerAudience: state.developerAudience ?? false,
      competitors: state.competitors ?? [],
      substitutes: state.substitutes ?? [],
      findings: (state.provisional?.opportunities ?? []).flatMap((item) => {
        const parsed = opportunitySchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
      pain: (state.provisional?.pain ?? []) as PainEvidence[],
    },
    working: Boolean(run.leaseExpiresAt && Date.parse(run.leaseExpiresAt) > Date.now()),
    error: run.error
      ? { code: run.error.code, title: run.error.code === "budget_exceeded" ? "Research reached its spending limit" : (ERROR_CATALOG[run.error.code]?.title ?? "Research didn't finish"), message: run.error.message, retryable: run.error.retryable }
      : outdated
        ? { code: "invalid_output", title: "Research needs a re-run", message: "This research was produced by an earlier version of FirstFold. Run it again to see customers, demand and channels.", retryable: true }
        : run.status === "completed" && !result?.success
          ? { code: "invalid_output", title: "Research didn't finish", message: ERROR_CATALOG.invalid_output.message, retryable: true }
          : null,
  };
}

/**
 * Evaluation only: profiles already-verified competitors with the real
 * competitor step (reads, verification, one model call), for re-checking a
 * live benchmark whose profiling failed. Spends through the normal caps.
 */
export async function profileCompetitorsForEval(deps: OpportunityDeps, analysisId: string, runKey: string, brief: ProductBrief, competitors: Competitor[]) {
  const state = { competitors, usage: emptyUsage(), limitations: [] } as unknown as OpportunityState;
  await competitorStep(deps, { analysisId, brief, runKey }, state);
  return { competitors: state.competitors ?? [], limitations: state.limitations ?? [], usage: state.usage };
}
