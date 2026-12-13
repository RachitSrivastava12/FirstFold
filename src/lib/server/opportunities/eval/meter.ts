/**
 * A hard spending meter for live benchmarks, independent of the pipeline's
 * own accounting. It wraps globalThis.fetch (which the Gemini SDK, the
 * Firecrawl client and the HN/GitHub providers all call per request), so
 * every real request counts: retries, failures and timeouts included.
 * A request that would exceed an approved cap, or that goes to a host the
 * benchmark has no reason to call, is refused before it leaves the process.
 *
 * Money: when `budgetUsd` is set, every paid request is checked BEFORE it
 * is sent against the spend so far plus that request's worst case at list
 * prices (a model call: its input estimated from the request size, plus the
 * model's full output limit, thinking included). Actual model tokens are
 * read from each response. So the ceiling holds even if every remaining
 * request is as expensive as it can possibly be.
 *
 * The ledger never records keys: query strings are dropped from URLs, and
 * headers are not stored.
 */

export type MeterCaps = {
  firecrawlSearches: number;
  /** Firecrawl scrape and map requests during the website analysis. */
  analysisReads: number;
  /** Firecrawl scrape requests during research. */
  researchReads: number;
  firecrawlCredits: number;
  modelRequests: number;
  hnRequests: number;
  githubRequests: number;
  /** Exa searches. Absent or 0: any Exa request is refused. */
  exaRequests?: number;
  /** Hacker News profile look-ups (free official API). Default 20. */
  hnProfileRequests?: number;
  /** Hard ceiling at list prices, enforced before each paid request. */
  budgetUsd?: number;
  prices?: MeterPrices;
};

/** List prices used for the ceiling. Override per benchmark when verified. */
export type MeterPrices = {
  firecrawlCreditUsd: number;
  exaSearchUsd: number;
  modelInputPerMillionUsd: number;
  modelOutputPerMillionUsd: number;
  /** The model's maximum output (thinking included): the worst case for one call. */
  modelMaxOutputTokens: number;
};

/** Gemini 3.1 Flash-Lite paid-tier list prices, verified on ai.google.dev 2026-12-12 (output includes thinking). Firecrawl per-credit price is the Hobby plan list price (unverified). */
export const DEFAULT_METER_PRICES: MeterPrices = {
  firecrawlCreditUsd: 0.0063,
  exaSearchUsd: 0.007,
  modelInputPerMillionUsd: 0.25,
  modelOutputPerMillionUsd: 1.5,
  modelMaxOutputTokens: 65_536,
};

export type Phase = "analysis" | "research";
type Kind = "firecrawl_search" | "firecrawl_scrape" | "firecrawl_map" | "model" | "hackernews" | "hn_profile" | "github" | "exa" | "redirect";

export type LedgerEntry = {
  phase: Phase;
  kind: Kind;
  target: string;
  credits: number;
  status: number | "network_error" | "refused";
  ms: number;
  tokens?: { input: number; output: number };
  /** Model calls: the worst-case cost reserved before sending. */
  worstUsd?: number;
  /** Exa: the cost Exa itself reported in the response (costDollars.total). */
  reportedUsd?: number;
};

export type Meter = {
  setPhase(phase: Phase): void;
  ledger: LedgerEntry[];
  refusals: string[];
  totals(): {
    firecrawlSearches: number;
    analysisReads: number;
    researchReads: number;
    firecrawlCredits: number;
    modelRequests: number;
    modelRequestsByPhase: Record<Phase, number>;
    hnRequests: number;
    githubRequests: number;
    exaRequests: number;
    /** Sum of what Exa reported charging; null when it reported nothing. */
    exaReportedUsd: number | null;
    estimatedUsd: number;
    failures: number;
    tokens: { input: number; output: number };
  };
  restore(): void;
};

function classify(url: URL): Kind | null {
  if (url.hostname === "api.firecrawl.dev") {
    if (url.pathname === "/v2/search") return "firecrawl_search";
    if (url.pathname === "/v2/scrape") return "firecrawl_scrape";
    if (url.pathname === "/v2/map") return "firecrawl_map";
    return null;
  }
  if (url.hostname === "generativelanguage.googleapis.com") return "model";
  if (url.hostname === "hn.algolia.com") return "hackernews";
  // Official HN user API (free): the links a person wrote in their own profile.
  if (url.hostname === "hacker-news.firebaseio.com") return /^\/v0\/user\/[\w-]+\.json$/.test(url.pathname) ? "hn_profile" : null;
  if (url.hostname === "api.github.com") return "github";
  if (url.hostname === "api.exa.ai") return url.pathname === "/search" ? "exa" : null;
  // Free: asking Google where an opaque search-result link points (the target is never loaded).
  if (/^(?:www\.)?google\.com$/.test(url.hostname) && /^\/(?:goto|url)\/?$/.test(url.pathname)) return "redirect";
  return null;
}

function bodyJson(init: RequestInit | undefined): Record<string, unknown> {
  try {
    return typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function installMeter(caps: MeterCaps, target: { fetch: typeof fetch } = globalThis): Meter {
  const original = target.fetch;
  let phase: Phase = "analysis";
  const ledger: LedgerEntry[] = [];
  const refusals: string[] = [];

  const count = (predicate: (entry: LedgerEntry) => boolean) => ledger.filter((entry) => entry.status !== "refused" && predicate(entry)).length;
  const credits = () => ledger.filter((entry) => entry.status !== "refused").reduce((sum, entry) => sum + entry.credits, 0);
  const prices = caps.prices ?? DEFAULT_METER_PRICES;
  /** Spend so far at list prices. A model call whose tokens are unknown counts at its worst case. */
  const spentUsd = () =>
    ledger
      .filter((entry) => entry.status !== "refused")
      .reduce((sum, entry) => sum + entry.credits * prices.firecrawlCreditUsd + (entry.kind === "exa" ? Math.max(prices.exaSearchUsd, entry.reportedUsd ?? 0) : 0) + (entry.kind === "model" ? (entry.tokens ? modelUsd(entry.tokens.input, entry.tokens.output) : (entry.worstUsd ?? 0)) : 0), 0);
  const modelUsd = (input: number, output: number) => (input / 1e6) * prices.modelInputPerMillionUsd + (output / 1e6) * prices.modelOutputPerMillionUsd;

  const metered = (async (input: string | URL | Request, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw);
    const kind = classify(url);
    const body = bodyJson(init);
    const shown = kind?.startsWith("firecrawl") && typeof body.url === "string" ? `${url.pathname} ${body.url}` : kind?.startsWith("firecrawl") && typeof body.query === "string" ? `${url.pathname} "${body.query}"` : `${url.hostname}${url.pathname}`;
    const cost = kind === "firecrawl_search" ? 2 * Math.max(1, Math.ceil(Number(body.limit ?? 10) / 10)) : kind === "firecrawl_scrape" || kind === "firecrawl_map" ? 1 : 0;

    const refuse = (reason: string) => {
      refusals.push(`${reason}: ${shown}`);
      ledger.push({ phase, kind: kind ?? "model", target: shown, credits: 0, status: "refused", ms: 0 });
      throw new Error(`Benchmark meter refused a request (${reason}).`);
    };
    if (!kind) refuse(`unexpected host ${url.hostname}`);
    if (cost > 0 && credits() + cost > caps.firecrawlCredits) refuse("Firecrawl credit cap");
    if (kind === "firecrawl_search" && count((entry) => entry.kind === "firecrawl_search") >= caps.firecrawlSearches) refuse("web search cap");
    if ((kind === "firecrawl_scrape" || kind === "firecrawl_map") && phase === "analysis" && count((entry) => entry.phase === "analysis" && entry.kind !== "model" && entry.kind.startsWith("firecrawl") && entry.kind !== "firecrawl_search") >= caps.analysisReads) refuse("website analysis read cap");
    if (kind === "firecrawl_map" && phase === "research") refuse("map is not part of research");
    if (kind === "firecrawl_scrape" && phase === "research" && count((entry) => entry.phase === "research" && entry.kind === "firecrawl_scrape") >= caps.researchReads) refuse("research read cap");
    if (kind === "model" && count((entry) => entry.kind === "model") >= caps.modelRequests) refuse("model request cap");
    if (kind === "hackernews" && count((entry) => entry.kind === "hackernews") >= caps.hnRequests) refuse("Hacker News cap");
    if (kind === "github" && count((entry) => entry.kind === "github") >= caps.githubRequests) refuse("GitHub cap");
    if (kind === "hn_profile" && count((entry) => entry.kind === "hn_profile") >= (caps.hnProfileRequests ?? 20)) refuse("Hacker News profile cap");
    if (kind === "exa" && count((entry) => entry.kind === "exa") >= (caps.exaRequests ?? 0)) refuse("Exa cap");
    if (kind === "redirect" && count((entry) => entry.kind === "redirect") >= 60) refuse("redirect look-up cap");
    // Only the priced tier: a plain search of at most 10 results, no page contents (exa.ai/pricing, read 2026-12-12).
    if (kind === "exa" && (Number(body.numResults ?? 10) > 10 || "contents" in body || !["auto", "fast", "neural", "keyword", undefined].includes(body.type as string | undefined))) refuse("Exa request outside the priced search tier");
    // Worst case for this request: input estimated generously from the body (3 characters a token), output at the model's limit.
    // Gemini's maxOutputTokens includes thinking tokens (ai.google.dev thinking docs, read 2026-12-12), so the request's own cap bounds its output.
    const requestedMax = Number((body.generationConfig as { maxOutputTokens?: unknown } | undefined)?.maxOutputTokens);
    const maxOutput = Number.isFinite(requestedMax) && requestedMax > 0 ? Math.min(requestedMax, prices.modelMaxOutputTokens) : prices.modelMaxOutputTokens;
    const worstUsd =
      kind === "model"
        ? modelUsd(Math.ceil((typeof init?.body === "string" ? init.body.length : 0) / 3), maxOutput)
        : kind === "exa"
          ? prices.exaSearchUsd
          : cost * prices.firecrawlCreditUsd;
    if (caps.budgetUsd !== undefined && worstUsd > 0 && spentUsd() + worstUsd > caps.budgetUsd) refuse(`money ceiling ($${caps.budgetUsd})`);

    const entry: LedgerEntry = { phase, kind: kind!, target: shown, credits: cost, status: "network_error", ms: 0, ...(kind === "model" ? { worstUsd } : {}) };
    ledger.push(entry);
    const started = Date.now();
    try {
      const response = await original(input, init);
      entry.status = response.status;
      if (kind === "model") {
        try {
          const json = (await response.clone().json()) as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
          const usage = json.usageMetadata;
          if (usage) entry.tokens = { input: usage.promptTokenCount ?? 0, output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) };
        } catch {
          // Not JSON (or streamed): tokens stay unknown.
        }
      }
      if (kind === "exa") {
        try {
          const reported = Number(((await response.clone().json()) as { costDollars?: { total?: unknown } }).costDollars?.total);
          if (Number.isFinite(reported)) entry.reportedUsd = reported;
        } catch {
          // No cost reported.
        }
      }
      return response;
    } finally {
      entry.ms = Date.now() - started;
    }
  }) as typeof fetch;

  target.fetch = metered;
  return {
    setPhase: (next) => {
      phase = next;
    },
    ledger,
    refusals,
    totals: () => ({
      firecrawlSearches: count((entry) => entry.kind === "firecrawl_search"),
      analysisReads: count((entry) => entry.phase === "analysis" && (entry.kind === "firecrawl_scrape" || entry.kind === "firecrawl_map")),
      researchReads: count((entry) => entry.phase === "research" && entry.kind === "firecrawl_scrape"),
      firecrawlCredits: credits(),
      modelRequests: count((entry) => entry.kind === "model"),
      modelRequestsByPhase: { analysis: count((entry) => entry.kind === "model" && entry.phase === "analysis"), research: count((entry) => entry.kind === "model" && entry.phase === "research") },
      hnRequests: count((entry) => entry.kind === "hackernews"),
      githubRequests: count((entry) => entry.kind === "github"),
      exaRequests: count((entry) => entry.kind === "exa"),
      exaReportedUsd: ledger.some((entry) => entry.reportedUsd !== undefined) ? ledger.reduce((sum, entry) => sum + (entry.reportedUsd ?? 0), 0) : null,
      /** At list prices; model calls with unknown tokens counted at their worst case. */
      estimatedUsd: Math.round(spentUsd() * 10_000) / 10_000,
      failures: ledger.filter((entry) => entry.status === "network_error" || (typeof entry.status === "number" && entry.status >= 400)).length,
      tokens: ledger.reduce((sum, entry) => ({ input: sum.input + (entry.tokens?.input ?? 0), output: sum.output + (entry.tokens?.output ?? 0) }), { input: 0, output: 0 }),
    }),
    restore: () => {
      target.fetch = original;
    },
  };
}
