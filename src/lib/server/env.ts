import { AppError } from "@/lib/server/app-error";

/**
 * Server-only configuration. Nothing here is NEXT_PUBLIC_ except the Supabase
 * URL, so secrets never reach the browser bundle. Values are read lazily so a
 * missing credential fails the one operation that needs it, with a clear
 * `config_missing` error, instead of crashing the whole app at boot.
 */

/** Gemini API docs (2026-12-12) list gemini-3.1-flash-lite as stable; it has a free tier. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

/** Verified on OpenRouter's model list (2026-12-12): newest Gemini Flash with structured outputs. */
export const DEFAULT_OPENROUTER_MODEL = "google/gemini-3.8-flash";

const LLM_PROVIDERS = ["gemini", "openrouter"] as const;
export type LlmProviderId = (typeof LLM_PROVIDERS)[number];

const THINKING_LEVELS = ["minimal", "low", "medium", "high"] as const;

const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = read(name);
  if (raw === undefined) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

/** Which LLM provider serves the pipeline. Gemini unless explicitly set to openrouter. */
export function getLlmProvider(): LlmProviderId {
  const value = read("LLM_PROVIDER")?.toLowerCase();
  if (value === undefined) return "gemini";
  const provider = LLM_PROVIDERS.find((id) => id === value);
  if (!provider) throw new AppError("config_missing", `LLM_PROVIDER must be "gemini" or "openrouter", got "${value}"`);
  return provider;
}

export type GeminiConfig = {
  apiKey: string;
  model: string;
  thinkingLevel: (typeof THINKING_LEVELS)[number];
};

export function getGeminiConfig(): GeminiConfig {
  const apiKey = read("GEMINI_API_KEY");
  if (!apiKey) throw new AppError("config_missing", "GEMINI_API_KEY is not set");
  const level = read("GEMINI_THINKING_LEVEL")?.toLowerCase();
  return {
    apiKey,
    model: read("GEMINI_MODEL") ?? DEFAULT_GEMINI_MODEL,
    thinkingLevel: THINKING_LEVELS.find((value) => value === level) ?? "low",
  };
}

export type OpenRouterConfig = {
  apiKey: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  siteUrl: string;
};

export function getOpenRouterConfig(): OpenRouterConfig {
  const apiKey = read("OPENROUTER_API_KEY");
  if (!apiKey) throw new AppError("config_missing", "OPENROUTER_API_KEY is not set");
  const effort = read("OPENROUTER_REASONING_EFFORT");
  return {
    apiKey,
    model: read("OPENROUTER_MODEL") ?? DEFAULT_OPENROUTER_MODEL,
    reasoningEffort: REASONING_EFFORTS.find((value) => value === effort) ?? "low",
    siteUrl: read("NEXT_PUBLIC_SITE_URL") ?? "http://localhost:3000",
  };
}

export function getFirecrawlApiKey(): string {
  const apiKey = read("FIRECRAWL_API_KEY");
  if (!apiKey) throw new AppError("config_missing", "FIRECRAWL_API_KEY is not set");
  return apiKey;
}

export type SupabaseConfig = { url: string; secretKey: string };

/** Null when Supabase isn't configured at all; throws when it's half configured. */
export function getSupabaseConfig(): SupabaseConfig | null {
  const url = read("NEXT_PUBLIC_SUPABASE_URL");
  const secretKey = read("SUPABASE_SECRET_KEY");
  if (!url && !secretKey) return null;
  if (!url || !secretKey) {
    throw new AppError("config_missing", "Set both NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY");
  }
  return { url, secretKey };
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Usage caps. Defaults are deliberately conservative; raise them via env. */
export function getLimits() {
  return {
    /** New analyses per browser session per hour. */
    perSessionHourly: readInt("ANALYSIS_LIMIT_PER_SESSION_HOURLY", 5, 1, 1000),
    /** New analyses per client IP per hour. */
    perIpHourly: readInt("ANALYSIS_LIMIT_PER_IP_HOURLY", 10, 1, 10000),
    /** New analyses across the whole deployment per day: the hard cost ceiling. */
    globalDaily: readInt("ANALYSIS_LIMIT_GLOBAL_DAILY", 200, 1, 1_000_000),
    /** Re-submitting the same URL within this window reopens the existing analysis. */
    dedupeWindowSeconds: readInt("ANALYSIS_DEDUPE_WINDOW_SECONDS", 600, 0, 86_400),
    /** Pages read besides the homepage (1 Firecrawl credit each, plus 1 for the site map). */
    websiteMaxSubpages: readInt("WEBSITE_MAX_SUBPAGES", 6, 0, 10),
  };
}

/**
 * Budgets for one prospect research run. Defaults keep a run under ~30
 * Firecrawl credits (search: 2 credits per 10 results; scrape: 1 per page)
 * and 3 to 4 model calls.
 */
export function getResearchLimits() {
  return {
    maxQueries: readInt("RESEARCH_MAX_QUERIES", 6, 1, 12),
    resultsPerQuery: readInt("RESEARCH_RESULTS_PER_QUERY", 8, 3, 10),
    maxCandidates: readInt("RESEARCH_MAX_CANDIDATES", 8, 1, 16),
    maxPages: readInt("RESEARCH_MAX_PAGES", 14, 1, 30),
    maxProspects: readInt("RESEARCH_MAX_PROSPECTS", 10, 1, 10),
    /** Research runs per browser session per day. */
    perSessionDaily: readInt("RESEARCH_LIMIT_PER_SESSION_DAILY", 5, 1, 100),
    /** Research runs across the deployment per day: the hard cost ceiling. */
    globalDaily: readInt("RESEARCH_LIMIT_GLOBAL_DAILY", 30, 1, 10_000),
    /** Reuse search results and page reads for this long (public web data, shared across analyses). */
    cacheTtlSeconds: readInt("RESEARCH_CACHE_TTL_SECONDS", 7 * 86_400, 0, 30 * 86_400),
  };
}

/** Optional. Raises GitHub search from 10 to 30 requests per minute. Never required. */
export function getGithubToken(): string | undefined {
  return read("GITHUB_TOKEN");
}

/** Optional. Server-only: never sent to the browser or logged. Exa is used only when this and OPP_MAX_EXA_SEARCHES are set. */
export function getExaApiKey(): string | undefined {
  return read("EXA_API_KEY");
}

/**
 * Hard ceilings for one opportunity research run. Defaults: 12 paid searches
 * (Exa replaces some), 30 prospect page reads, 8 competitor page reads from
 * their own allowance, 18 model calls, and a $0.70 hard stop. A normal run
 * estimates at about $0.45 at list prices. Hacker News and GitHub are free.
 */
export function getOpportunityLimits() {
  return {
    webSearches: readInt("OPP_MAX_WEB_SEARCHES", 12, 0, 20),
    webResultsPerQuery: readInt("OPP_WEB_RESULTS_PER_QUERY", 8, 3, 10),
    hnSearches: readInt("OPP_MAX_HN_SEARCHES", 8, 0, 20),
    githubSearches: readInt("OPP_MAX_GITHUB_SEARCHES", 5, 0, 10),
    /**
     * Exa searches per run. Default 0: Exa is off until explicitly given a
     * budget. They replace (never add to) web searches on the customers
     * track, so turning Exa on doesn't increase the number of searches.
     */
    exaSearches: readInt("OPP_MAX_EXA_SEARCHES", 0, 0, 10),
    /** GitHub repository look-ups to confirm an integration request comes from a real project. Free; count as GitHub requests. */
    repoChecks: readInt("OPP_MAX_REPO_CHECKS", 3, 0, 10),
    /** How long Exa results are reused. Kept short: see the Exa terms note in providers.ts. */
    exaCacheSeconds: readInt("OPP_EXA_CACHE_SECONDS", 86_400, 0, 7 * 86_400),
    structuredResultsPerQuery: readInt("OPP_STRUCTURED_RESULTS_PER_QUERY", 8, 3, 20),
    /** Prospect pages read with Firecrawl. Competitor pages have their own allowance below. */
    scrapes: readInt("OPP_MAX_SCRAPES", 30, 0, 40),
    /** Competitor homepages checked (their own read allowance, never taken from prospect reads). */
    competitorChecks: readInt("OPP_MAX_COMPETITOR_CHECKS", 5, 0, 8),
    /** Competitor pricing pages read for the market comparison (competitor allowance). */
    pricingReads: readInt("OPP_MAX_PRICING_READS", 3, 0, 8),
    /** Pages read at once. Firecrawl's free plan allows 2 concurrent requests; paid plans more. */
    readConcurrency: readInt("OPP_READ_CONCURRENCY", 2, 1, 6),
    /** Paid searches held back for a second, targeted pass when the first finds too few prospects. */
    secondPassSearches: readInt("OPP_SECOND_PASS_SEARCHES", 3, 0, 6),
    /** Candidates shown to the low-cost triage call(s), as one line each. */
    triageCandidates: readInt("OPP_MAX_TRIAGE_CANDIDATES", 80, 0, 160),
    /** Sources sent to the model for full assessment. */
    sourcesAssessed: readInt("OPP_MAX_SOURCES_ASSESSED", 56, 1, 80),
    llmCalls: readInt("OPP_MAX_LLM_CALLS", 18, 3, 20),
    /** Ignore discussions older than this for demand and switching signals. */
    recencyDays: readInt("OPP_RECENCY_DAYS", 540, 30, 3650),
    /** Most opportunities kept per track. */
    maxOpportunities: readInt("OPP_MAX_OPPORTUNITIES", 15, 1, 20),
    /** Stop starting new paid work once the estimate passes this. */
    hardBudgetUsd: readFloat("OPP_HARD_BUDGET_USD", 0.7, 0.05, 10),
  };
}

function readFloat(name: string, fallback: number, min: number, max: number): number {
  const raw = read(name);
  if (raw === undefined) return fallback;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}
