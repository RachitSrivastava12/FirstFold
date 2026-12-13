/**
 * Offline evaluation of opportunity research against the SYNTHETIC
 * fixtures. Every provider is scripted: no network, no credits, no model
 * calls. Results here say whether the rules behave as intended on known
 * cases; they say nothing about real-world usefulness, which only a live
 * benchmark can measure. Reports keep the two apart.
 */
import { LABEL_ORDER, LABEL_TEXT, REJECTION_LABELS, type OpportunityResearch, type RejectionReason } from "@/lib/intelligence/opportunities";
import { normalizeForMatch } from "@/lib/server/intelligence/evidence";
import { AppError } from "@/lib/server/app-error";
import type { ScrapeOptions, ScrapedPage, SearchResult } from "@/lib/server/extraction/firecrawl";
import type { StructuredRequest, StructuredResult } from "@/lib/server/llm";
import type { OpportunityLimits } from "@/lib/server/opportunities/budget";
import { EVAL_NOW, EVAL_WORLDS, fixtureSourceText, type EvalWorld } from "@/lib/server/opportunities/eval/fixtures";
import { runOpportunityResearchToCompletion, toOpportunityView, type OpportunityDeps } from "@/lib/server/opportunities/pipeline";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { resetMemoryProductStore } from "@/lib/server/product-store";
import { fixtureCustomers, fixtureWebsite } from "@/test/fixtures";

export const EVAL_OWNER = "e".repeat(64);

export type WorldOptions = {
  limits?: Partial<OpportunityLimits>;
  /** Make every GitHub search fail with a server error. */
  githubDown?: boolean;
  /** Make Hacker News time out. */
  hnTimeout?: boolean;
  /** Make every model call fail (retryably) this many times first. */
  modelFailures?: number;
  /** Configure Exa with a scripted key (needs limits.exaSearches too). */
  exa?: boolean;
  /** Exa responds with this HTTP status instead of results. */
  exaStatus?: number;
  /** Destinations for opaque search redirects (google.com/goto links). */
  redirects?: Record<string, string>;
  /** The first read of each of these URLs is rate limited (429) by Firecrawl. */
  throttleOnce?: string[];
};

export type World = {
  deps: OpportunityDeps;
  store: MemoryAnalysisStore;
  fixture: EvalWorld;
  calls: { llm: Record<string, number>; hn: number; github: number; web: number; scrape: string[]; exa: Array<{ query: string; body: Record<string, unknown>; apiKey: string | null }> };
};

const usage = { provider: "gemini" as const, model: "scripted", promptTokens: 1_000, completionTokens: 400, totalTokens: 1_400, costUsd: null, attempts: 1 };

export function scriptedWorld(fixture: EvalWorld = EVAL_WORLDS[0], options: WorldOptions = {}): World {
  // A world is a fresh deployment: plans and workspaces start empty too.
  resetMemoryProductStore();
  const store = new MemoryAnalysisStore(() => new Date(EVAL_NOW));
  const calls: World["calls"] = { llm: {}, hn: 0, github: 0, web: 0, scrape: [], exa: [] };
  let failuresLeft = options.modelFailures ?? 0;
  const throttled = new Set(options.throttleOnce ?? []);
  let virtualNow = EVAL_NOW;

  const llm = async <T,>(request: StructuredRequest<T>): Promise<StructuredResult<T>> => {
    calls.llm[request.name] = (calls.llm[request.name] ?? 0) + 1;
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      throw new AppError("provider_busy", "scripted model failure");
    }
    const user = request.messages.find((message) => message.role === "user")?.content ?? "";
    let data: unknown;
    if (request.name === "research_strategy") data = fixture.strategy;
    else if (request.name === "opportunity_plan") data = fixture.plan;
    else if (request.name === "opportunity_refine") data = fixture.refine ?? { queries: [] };
    else if (request.name === "candidate_triage") {
      const lines = [...user.matchAll(/^(C\d+) \| track=\w+ \| \w+ \| [^|]+ \| (\S+) \|/gm)];
      data = { verdicts: lines.map(([, id, url]) => ({ id, role: fixture.triage[url] ?? "fits_track" })) };
    } else if (request.name === "opportunity_assessment") {
      const ids = [...user.matchAll(/<source id="(R\d+)"[^>]*?url="([^"]+)"/g)];
      data = { assessments: ids.flatMap(([, id, url]) => (fixture.assessments[url] ? [{ ...fixture.assessments[url], sourceId: id }] : [])) };
    } else if (request.name === "competitor_profiles") {
      // No scripted profiles: every competitor gets an empty (unverified) profile.
      const ids = [...user.matchAll(/<competitor id="(P\d+)"/g)];
      data = { profiles: ids.map(([, id]) => ({ id, audience: "", capabilities: [], pricingModel: "not_published", pricingSummary: "", pricingQuote: "", sharedCapabilityIds: [] })) };
    } else if (request.name === "market_synthesis") {
      data = { painPoints: [], gaps: [], experiments: [] };
    } else if (request.name === "team_people") {
      // Scripted per page URL; the pipeline still verifies every name against the page.
      const ids = [...user.matchAll(/<page id="(T\d+)"[^>]*?url="([^"]+)"/g)];
      data = { people: ids.flatMap(([, id, url]) => (fixture.teamPeople?.[url] ?? []).map((person) => ({ ...person, pageId: id }))) };
    } else throw new Error(`unscripted model call ${request.name}`);
    return { data: request.schema.parse(data), usage };
  };

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "api.exa.ai") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.exa.push({ query: String(body.query), body, apiKey: new Headers(init?.headers).get("x-api-key") });
      if (options.exaStatus) return new Response("{}", { status: options.exaStatus });
      return Response.json({ requestId: "scripted", results: fixture.exa?.[String(body.query)] ?? [], costDollars: { total: 0.007 } });
    }
    if (url.hostname === "hn.algolia.com") {
      calls.hn += 1;
      if (options.hnTimeout) throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
      return Response.json({ hits: fixture.hn[url.searchParams.get("query") ?? ""] ?? [] });
    }
    if (url.hostname === "api.github.com") {
      calls.github += 1;
      if (options.githubDown) return new Response("oops", { status: 502 });
      const repoPath = url.pathname.match(/^\/repos\/([\w.-]+\/[\w.-]+)$/);
      if (repoPath) {
        const meta = fixture.repos?.[repoPath[1]];
        return meta ? Response.json({ full_name: repoPath[1], name: repoPath[1].split("/")[1], ...meta }) : new Response("Not Found", { status: 404 });
      }
      const query = (url.searchParams.get("q") ?? "").split(" is:issue")[0];
      return Response.json({ items: fixture.github[query] ?? [] });
    }
    throw new Error(`unexpected fetch ${url.href}`);
  }) as typeof fetch;

  const searchWeb = async (request: { query: string }): Promise<SearchResult[]> => {
    calls.web += 1;
    return fixture.web[request.query] ?? [];
  };
  const scrape = async (request: ScrapeOptions): Promise<ScrapedPage> => {
    calls.scrape.push(request.url);
    if (throttled.has(request.url)) {
      throttled.delete(request.url);
      throw new AppError("provider_busy", "Firecrawl rate limited (429)", { retryAfterSeconds: 5 });
    }
    const page = fixture.pages[request.url];
    if (!page || page === "error") throw new AppError("extraction_failed", `scripted failure for ${request.url}`);
    return page;
  };

  const deps: OpportunityDeps = {
    store,
    llm: llm as OpportunityDeps["llm"],
    fetch: fetchImpl,
    searchWeb: searchWeb as OpportunityDeps["searchWeb"],
    // Never touches the network: opaque links resolve only when the world scripts a destination.
    resolveRedirect: async (url: string) => options.redirects?.[url] ?? null,
    scrape,
    // The only "private" host in the fixture world.
    assertSafeUrl: async (url) => {
      if (new URL(url).hostname === "internal.example") throw new AppError("unsafe_url", "private address");
    },
    clock: () => virtualNow,
    // Waiting advances the scripted clock, so cooldowns expire without real time passing.
    sleep: async (ms: number) => { virtualNow += ms; },
    log: () => {},
    limits: options.limits,
    exaApiKey: options.exa ? "scripted-exa-key" : undefined,
  };
  return { deps, store, fixture, calls };
}

/** Creates an analysis with the fixture's synthetic profile, ready for research. */
export async function seedAnalysis(store: MemoryAnalysisStore, fixture: EvalWorld = EVAL_WORLDS[0]): Promise<string> {
  const { id } = await store.createOrReuse({ ownerHash: EVAL_OWNER, submittedUrl: `https://${fixture.domain}`, normalizedUrl: `https://${fixture.domain}/`, domain: fixture.domain, dedupeWindowSeconds: 0 });
  await store.saveProfile(id, { profile: fixture.profile, website: fixtureWebsite, usage, schemaVersion: 3 });
  await store.saveCustomers(id, { customers: fixtureCustomers });
  return id;
}

export type ExpectationRow = { url: string; label: string; expected: string; actual: string; pass: boolean };

function describeOpportunity(item: OpportunityResearch["opportunities"][number], expected: EvalWorld["expected"][string]): string {
  if (expected.outcome !== "opportunity") return `opportunity ${item.track} ${item.label}`;
  return [
    `opportunity ${item.track} ${item.label}`,
    expected.action ? `action:${item.action.kind}` : "",
    expected.subject ? `subject:${item.subject.name}` : "",
    expected.buyingIntent ? `intent:${item.demand?.buyingIntent ?? "n/a"}` : "",
    expected.contact !== undefined ? `contact:${Boolean(item.account?.contactRoute)}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function acceptedReasons(expected: Extract<EvalWorld["expected"][string], { outcome: "rejected" }>): RejectionReason[] {
  return [expected.reason, ...(expected.also ?? [])];
}

function describeExpected(expected: EvalWorld["expected"][string]): string {
  if (expected.outcome === "rejected") return `rejected ${acceptedReasons(expected).join("|")}`;
  return [
    `opportunity ${expected.track} ${expected.label}`,
    expected.action ? `action:${expected.action}` : "",
    expected.subject ? `subject:${expected.subject}` : "",
    expected.buyingIntent ? `intent:${expected.buyingIntent}` : "",
    expected.contact !== undefined ? `contact:${expected.contact}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Compares each labelled fixture with what the pipeline produced. */
export function compareWithExpectations(result: OpportunityResearch, fixture: EvalWorld): ExpectationRow[] {
  return Object.entries(fixture.expected).map(([url, expected]) => {
    const opportunity = result.opportunities.find((item) => item.evidence.some((evidence) => evidence.url === url));
    const rejected = result.rejected.find((item) => item.url === url);
    const actual = opportunity ? describeOpportunity(opportunity, expected) : rejected ? `rejected ${rejected.reason}` : "missing";
    const expectedText = describeExpected(expected);
    const acceptable = expected.outcome === "rejected" && rejected && !opportunity && acceptedReasons(expected).includes(rejected.reason);
    return { url, label: expected.case, expected: expectedText, actual, pass: actual === expectedText || Boolean(acceptable) };
  });
}

export type UsefulnessMetrics = {
  /** Produced opportunities that a correct pipeline would produce. */
  commercialRelevance: { relevant: number; produced: number };
  /** Expected opportunities produced with the right track and label. */
  recall: { found: number; expected: number };
  /** Expected rejections rejected for the right reason. */
  rejectionAccuracy: { correct: number; expected: number };
  /** Evidence excerpts found verbatim in the fixture text, and subjects that match the labelled identity. */
  attribution: { verifiedQuotes: number; quotes: number; correctSubjects: number; subjectsChecked: number };
  /** Opportunities whose recommended action is the expected realistic one. */
  actionability: { correct: number; checked: number };
  /** Share of candidates that passed screening and triage which the model actually assessed. */
  coverage: { assessed: number; eligible: number };
  /** Plan properties showing the strategy adapted to the product. */
  strategy: Array<{ name: string; pass: boolean }>;
  /** Errors by kind, so wrong results and missed results are never netted against each other. */
  errors: {
    /** Returned as an opportunity, but should have been rejected. */
    falsePositives: string[];
    /** Should have been returned, but was rejected or missing. */
    falseNegatives: string[];
    /** Returned with a stronger label than deserved (label inflation). */
    overRated: string[];
    /** Returned with a weaker label than deserved, or in the wrong track. */
    underRated: string[];
    /** Rejected, but for a different reason than expected. */
    wrongReason: string[];
  };
};

function classifyErrors(result: OpportunityResearch, fixture: EvalWorld): UsefulnessMetrics["errors"] {
  const errors: UsefulnessMetrics["errors"] = { falsePositives: [], falseNegatives: [], overRated: [], underRated: [], wrongReason: [] };
  for (const [url, expected] of Object.entries(fixture.expected)) {
    const opportunity = result.opportunities.find((item) => item.evidence.some((evidence) => evidence.url === url));
    const rejected = result.rejected.find((item) => item.url === url);
    const name = `${expected.case} (${url})`;
    if (expected.outcome === "rejected") {
      if (opportunity) errors.falsePositives.push(`${name}: returned as ${opportunity.track} ${opportunity.label}`);
      else if (!rejected) errors.wrongReason.push(`${name}: missing from the result`);
      else if (!acceptedReasons(expected).includes(rejected.reason)) errors.wrongReason.push(`${name}: rejected as ${rejected.reason}`);
      continue;
    }
    if (!opportunity) {
      errors.falseNegatives.push(`${name}: ${rejected ? `rejected as ${rejected.reason}` : "missing"}`);
      continue;
    }
    if (opportunity.track !== expected.track || LABEL_ORDER[opportunity.label] > LABEL_ORDER[expected.label]) errors.underRated.push(`${name}: ${opportunity.track} ${opportunity.label}, expected ${expected.track} ${expected.label}`);
    else if (LABEL_ORDER[opportunity.label] < LABEL_ORDER[expected.label]) errors.overRated.push(`${name}: ${opportunity.label}, expected ${expected.label}`);
  }
  const labelled = new Set(Object.keys(fixture.expected));
  for (const item of result.opportunities) if (!labelled.has(item.evidence[0].url)) errors.falsePositives.push(`unlabelled result ${item.evidence[0].url}: ${item.track} ${item.label}`);
  return errors;
}

export function usefulness(result: OpportunityResearch, fixture: EvalWorld): UsefulnessMetrics {
  const expected = Object.entries(fixture.expected);
  const wanted = new Map(expected.filter(([, item]) => item.outcome === "opportunity"));
  const text = fixtureSourceText(fixture);
  const produced = result.opportunities;
  const relevant = produced.filter((item) => wanted.has(item.evidence[0].url));
  const found = expected.filter(([url, item]) => item.outcome === "opportunity" && produced.some((opp) => opp.evidence[0].url === url && opp.track === item.track && opp.label === item.label));
  const rejections = expected.filter(([, item]) => item.outcome === "rejected");
  const quotes = produced.flatMap((item) => item.evidence);
  const subjects = produced.flatMap((item) => {
    const expectation = wanted.get(item.evidence[0].url);
    return expectation?.outcome === "opportunity" && expectation.subject ? [item.subject.name === expectation.subject] : [];
  });
  const actions = produced.flatMap((item) => {
    const expectation = wanted.get(item.evidence[0].url);
    return expectation?.outcome === "opportunity" && expectation.action ? [item.action.kind === expectation.action] : [];
  });
  const m = result.metrics;
  return {
    commercialRelevance: { relevant: relevant.length, produced: produced.length },
    recall: { found: found.length, expected: wanted.size },
    rejectionAccuracy: {
      correct: rejections.filter(([url, item]) => item.outcome === "rejected" && !produced.some((opp) => opp.evidence[0].url === url) && result.rejected.some((rejection) => rejection.url === url && acceptedReasons(item).includes(rejection.reason))).length,
      expected: rejections.length,
    },
    attribution: {
      verifiedQuotes: quotes.filter((evidence) => normalizeForMatch(text[evidence.url] ?? "").includes(normalizeForMatch(evidence.excerpt.replace(/…$/, "")))).length,
      quotes: quotes.length,
      correctSubjects: subjects.filter(Boolean).length,
      subjectsChecked: subjects.length,
    },
    actionability: { correct: actions.filter(Boolean).length, checked: actions.length },
    coverage: { assessed: m.assessed, eligible: Math.max(0, m.candidatesDiscovered - m.screenedOut - m.triagedOut) },
    strategy: fixture.planChecks.map((check) => ({ name: check.name, pass: check.check(result.plan) })),
    errors: classifyErrors(result, fixture),
  };
}

export async function runOfflineEvaluation(fixture: EvalWorld = EVAL_WORLDS[0], options: WorldOptions = {}) {
  const world = scriptedWorld(fixture, options);
  const id = await seedAnalysis(world.store, fixture);
  const started = performance.now();
  const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
  const wallMs = Math.round(performance.now() - started);
  if (!run) throw new Error("research run missing");
  const view = toOpportunityView(run);
  if (!view.result) throw new Error(`research did not complete: ${JSON.stringify(view.error)} (${run.error?.message ?? ""})`);
  return { world, analysisId: id, view, result: view.result, rows: compareWithExpectations(view.result, fixture), metrics: usefulness(view.result, fixture), wallMs };
}

const ratio = (a: number, b: number) => `${a}/${b}${b ? ` (${Math.round((a / b) * 100)}%)` : ""}`;

/** A plain-text report for the evaluation command. */
export function formatReport(runs: Array<Awaited<ReturnType<typeof runOfflineEvaluation>>>): string {
  const lines = ["FirstFold opportunity research: OFFLINE evaluation", "SYNTHETIC fixtures and scripted providers. Not real research; says nothing about live usefulness.", ""];
  for (const run of runs) {
    const { result, rows, metrics: u } = run;
    const m = result.metrics;
    lines.push(
      `== ${run.world.fixture.description}`,
      `Strategy: ${result.strategy.archetype}; sources: ${result.strategy.sources.map((source) => `${source.provider}→[${source.tracks.join(",") || "none"}]`).join(" ")}`,
      ...u.strategy.map((check) => `  ${check.pass ? "PASS" : "FAIL"}  plan: ${check.name}`),
      `Labelled cases: ${rows.filter((row) => row.pass).length}/${rows.length} correct`,
      ...rows.map((row) => `  ${row.pass ? "PASS" : "FAIL"}  ${row.label.padEnd(56)} ${row.pass ? row.expected : `expected ${row.expected}, got ${row.actual}`}`),
      "Usefulness metrics",
      `  commercial relevance (precision) ${ratio(u.commercialRelevance.relevant, u.commercialRelevance.produced)} | recall ${ratio(u.recall.found, u.recall.expected)}`,
      `  rejection accuracy ${ratio(u.rejectionAccuracy.correct, u.rejectionAccuracy.expected)} | actionability ${ratio(u.actionability.correct, u.actionability.checked)}`,
      `  attribution: quotes verified ${ratio(u.attribution.verifiedQuotes, u.attribution.quotes)}, subjects correct ${ratio(u.attribution.correctSubjects, u.attribution.subjectsChecked)}`,
      `  coverage: assessed ${ratio(u.coverage.assessed, u.coverage.eligible)} of candidates that survived screening and triage`,
      `  false positives ${u.errors.falsePositives.length} | false negatives ${u.errors.falseNegatives.length} | over-rated ${u.errors.overRated.length} | under-rated ${u.errors.underRated.length} | wrong rejection reason ${u.errors.wrongReason.length}`,
      ...u.errors.falsePositives.map((text) => `    FP  ${text}`),
      ...u.errors.falseNegatives.map((text) => `    FN  ${text}`),
      ...u.errors.overRated.map((text) => `    OVER  ${text}`),
      ...u.errors.underRated.map((text) => `    UNDER  ${text}`),
      ...u.errors.wrongReason.map((text) => `    REASON  ${text}`),
      `  by track ${JSON.stringify(m.byTrack)} | by label ${Object.entries(m.byLabel).map(([label, n]) => `${LABEL_TEXT[label as keyof typeof LABEL_TEXT]} ×${n}`).join(", ")}`,
      `  discovered ${m.candidatesDiscovered} | screened out ${m.screenedOut} | triaged out ${m.triagedOut} | assessed ${m.assessed} | not assessed (budget) ${m.eligibleNotAssessed}`,
      `  rejection reasons: ${Object.entries(m.rejectionReasons).map(([reason, n]) => `${REJECTION_LABELS[reason as keyof typeof REJECTION_LABELS]} ×${n}`).join("; ")}`,
      `  usage: model calls ${result.usage.llmCalls}, Firecrawl ${result.usage.firecrawlSearches} searches + ${result.usage.firecrawlScrapes} reads, HN ${result.usage.hnRequests}, GitHub ${result.usage.githubRequests} (scripted: nothing spent)`,
      "",
    );
  }
  return lines.join("\n");
}
