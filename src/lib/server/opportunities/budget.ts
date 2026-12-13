import type { ResearchUsage } from "@/lib/intelligence/opportunities";
import { getOpportunityLimits } from "@/lib/server/env";

/**
 * Hard limits and cost estimates for one opportunity research run.
 *
 * Prices are list-price ESTIMATES used only to stop runaway spend and to
 * report an estimated cost. They are not bills and have not been checked
 * against an invoice. Override them with env vars when pricing is confirmed:
 * - OPP_USD_PER_FIRECRAWL_CREDIT: default 0.0063 (Firecrawl Hobby plan list
 *   price divided by its credits, as understood on 2026-12-12; unverified).
 * - OPP_USD_PER_MTOK_IN / OPP_USD_PER_MTOK_OUT: default 0.25 / 1.50 per
 *   million tokens, a deliberately high guess for a Flash-Lite-class model.
 *   On Gemini's free tier the actual charge is $0.
 * - OPP_USD_PER_EXA_SEARCH: default 0.007 (Exa /search, auto type, up to
 *   10 results, from exa.ai/pricing on 2026-12-12; no contents requested).
 * Hacker News (Algolia) and GitHub search are free.
 */

function price(name: string, fallback: number): number {
  const value = Number.parseFloat(process.env[name] ?? "");
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function getPrices() {
  return {
    firecrawlCredit: price("OPP_USD_PER_FIRECRAWL_CREDIT", 0.0063),
    inputPerMillion: price("OPP_USD_PER_MTOK_IN", 0.25),
    outputPerMillion: price("OPP_USD_PER_MTOK_OUT", 1.5),
    exaSearch: price("OPP_USD_PER_EXA_SEARCH", 0.007),
  };
}

export type OpportunityLimits = ReturnType<typeof getOpportunityLimits>;

export function emptyUsage(): ResearchUsage {
  return {
    firecrawlSearches: 0,
    firecrawlScrapes: 0,
    firecrawlCredits: 0,
    hnRequests: 0,
    githubRequests: 0,
    exaRequests: 0,
    exaReportedUsd: 0,
    repoChecks: 0,
    competitorReads: 0,
    llmCalls: 0,
    llmInputTokens: 0,
    llmOutputTokens: 0,
    cacheHits: 0,
    duplicatesAvoided: 0,
    estimatedUsd: 0,
    actualUsd: null,
  };
}

export function estimateUsd(usage: ResearchUsage, prices = getPrices()): number {
  const usd =
    usage.firecrawlCredits * prices.firecrawlCredit +
    (usage.exaRequests ?? 0) * prices.exaSearch +
    (usage.llmInputTokens / 1_000_000) * prices.inputPerMillion +
    (usage.llmOutputTokens / 1_000_000) * prices.outputPerMillion;
  return Math.round(usd * 10_000) / 10_000;
}

/** scrape: a prospect page read. competitor_read: a competitor homepage or pricing page, from its own allowance so market research never starves prospect discovery. */
export type Spend = "web_search" | "exa" | "search_total" | "scrape" | "competitor_read" | "hn" | "github" | "repo_check" | "llm";

/** Competitor homepages plus pricing pages: their own read allowance. */
export function competitorReadCap(limits: OpportunityLimits): number {
  return limits.competitorChecks + limits.pricingReads;
}

const prospectReads = (usage: ResearchUsage) => usage.firecrawlScrapes - (usage.competitorReads ?? 0);

/** Whether one more unit of this kind fits within the run's hard limits. */
export function canSpend(usage: ResearchUsage, limits: OpportunityLimits, kind: Spend): boolean {
  const overBudget = estimateUsd(usage) >= limits.hardBudgetUsd;
  switch (kind) {
    case "search_total": return usage.firecrawlSearches + usage.exaRequests < limits.webSearches;
    case "web_search":
      return !overBudget && usage.firecrawlSearches + usage.exaRequests < limits.webSearches;
    case "exa":
      return !overBudget && usage.firecrawlSearches + usage.exaRequests < limits.webSearches && usage.exaRequests < limits.exaSearches;
    case "scrape":
      return !overBudget && prospectReads(usage) < limits.scrapes;
    case "competitor_read":
      return !overBudget && (usage.competitorReads ?? 0) < competitorReadCap(limits);
    case "llm":
      return !overBudget && usage.llmCalls < limits.llmCalls;
    case "hn":
      return usage.hnRequests < limits.hnSearches;
    case "github":
      return usage.githubRequests < limits.githubSearches;
    case "repo_check":
      // Repository look-ups come out of the same GitHub request pool as searches.
      return (usage.repoChecks ?? 0) < limits.repoChecks && usage.githubRequests < limits.githubSearches;
  }
}

/** Records a provider call. Firecrawl search costs 2 credits per 10 results; a scrape costs 1. */
export function recordSpend(usage: ResearchUsage, kind: Spend, detail: { results?: number; inputTokens?: number; outputTokens?: number } = {}) {
  switch (kind) {
    case "search_total": break;
    case "web_search":
      usage.firecrawlSearches += 1;
      usage.firecrawlCredits += 2 * Math.max(1, Math.ceil((detail.results ?? 0) / 10));
      break;
    case "exa":
      usage.exaRequests = (usage.exaRequests ?? 0) + 1;
      break;
    case "scrape":
      usage.firecrawlScrapes += 1;
      usage.firecrawlCredits += 1;
      break;
    case "competitor_read":
      usage.firecrawlScrapes += 1;
      usage.firecrawlCredits += 1;
      usage.competitorReads = (usage.competitorReads ?? 0) + 1;
      break;
    case "hn":
      usage.hnRequests += 1;
      break;
    case "github":
      usage.githubRequests += 1;
      break;
    case "repo_check":
      usage.repoChecks = (usage.repoChecks ?? 0) + 1;
      usage.githubRequests += 1;
      break;
    case "llm":
      usage.llmCalls += 1;
      usage.llmInputTokens += detail.inputTokens ?? 0;
      usage.llmOutputTokens += detail.outputTokens ?? 0;
      break;
  }
  usage.estimatedUsd = estimateUsd(usage);
}

/** The most a run can cost under the current limits, for the approval checkpoint. */
export function maximumRunCost(limits: OpportunityLimits = getOpportunityLimits(), prices = getPrices()) {
  const credits = limits.webSearches * 2 * Math.ceil(limits.webResultsPerQuery / 10) + limits.scrapes + competitorReadCap(limits);
  // Per call: up to ~12k input tokens and the largest output cap (8k).
  const inputTokens = limits.llmCalls * 12_000;
  const outputTokens = limits.llmCalls * 8_000;
  const usd = credits * prices.firecrawlCredit + limits.exaSearches * prices.exaSearch + (inputTokens / 1e6) * prices.inputPerMillion + (outputTokens / 1e6) * prices.outputPerMillion;
  return { credits, exaSearches: limits.exaSearches, llmCalls: limits.llmCalls, inputTokens, outputTokens, usd: Math.round(usd * 1000) / 1000, hardBudgetUsd: limits.hardBudgetUsd };
}

/** The run's hard cap for one kind of spend. */
export function capFor(limits: OpportunityLimits, kind: Spend): number {
  switch (kind) {
    case "search_total": return limits.webSearches;
    case "web_search":
      return limits.webSearches;
    case "exa":
      return limits.exaSearches;
    case "scrape":
      return limits.scrapes;
    case "competitor_read":
      return competitorReadCap(limits);
    case "llm":
      return limits.llmCalls;
    case "hn":
      return limits.hnSearches;
    case "github":
      return limits.githubSearches;
    case "repo_check":
      return limits.repoChecks;
  }
}

/**
 * The durable backstop. Usage in the run's state is saved when a step ends,
 * so a worker that crashes, or loses its lease mid-step (its save is then
 * refused), would leave requests it already sent uncounted, and a retry
 * could exceed the cap. The store's per-run spend ledger lives outside the
 * run's state, is consumed BEFORE each request, and has no time window, so
 * the cap holds across midnight, crashes, expired leases, retried steps,
 * concurrent workers and the browser disconnecting. An explicit restart of
 * a failed run gets a new run id, and with it a new budget.
 */
export async function reserveDurably(
  store: { reserveRunSpend(runId: string, kind: string, cap: number): Promise<boolean> },
  runId: string,
  kind: Spend,
  cap: number,
): Promise<boolean> {
  if (cap <= 0) return false;
  return store.reserveRunSpend(runId, kind, cap);
}
