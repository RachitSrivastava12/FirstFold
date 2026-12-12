import type { StageError } from "@/lib/analysis/errors";
import {
  IMPLEMENTED_STAGE_IDS,
  MAX_STAGE_ATTEMPTS,
  STAGE_LEASE_SECONDS,
  type ImplementedStageId,
  type StageId,
} from "@/lib/analysis/stages";
import { canRetry, nextAction, toStageViews } from "@/lib/analysis/state";
import type { AdvanceResponse, AnalysisRecord, AnalysisSnapshot } from "@/lib/analysis/types";
import { PROFILE_SCHEMA_VERSION } from "@/lib/intelligence/schema";
import { parseWebsiteUrl } from "@/lib/validation";
import { AppError, toAppError } from "@/lib/server/app-error";
import { getLimits } from "@/lib/server/env";
import { extractWebsite } from "@/lib/server/extraction/website";
import { generateCustomerInsights, generateProductUnderstanding } from "@/lib/server/intelligence/generate";
import { toResearchView } from "@/lib/server/research/runner";
import type { AnalysisStore } from "@/lib/server/store/types";
import { resolveSafeWebsite, type LookupFn } from "@/lib/server/url-safety";

/**
 * The analysis pipeline, as explicit stage-based requests:
 *
 *   POST /api/analyses              validate → rate limit → create (or reuse)
 *   POST /api/analyses/:id/advance  claim the next stage → run it → persist → snapshot
 *
 * Each advance call does one stage inside its own request, so nothing depends
 * on background promises surviving a serverless response. The browser calls
 * advance until the analysis completes or fails; a refresh simply resumes
 * from the persisted state. Stage claims are atomic with a lease, so two tabs
 * can't run the same stage twice, and a request that dies mid-stage is
 * re-claimed after its lease expires.
 */

export type PipelineDeps = {
  store: AnalysisStore;
  extract?: typeof extractWebsite;
  generateProfile?: typeof generateProductUnderstanding;
  generateCustomers?: typeof generateCustomerInsights;
  lookup?: LookupFn;
  now?: () => number;
  /** Time budget for one advance request (stays under the route's maxDuration). */
  budgetMs?: number;
  log?: (message: string, details: Record<string, unknown>) => void;
};

const defaultLog = (message: string, details: Record<string, unknown>) => console.error(`[analysis] ${message}`, details);

/* ----------------------------------------------------------------------------
 * Create
 * ------------------------------------------------------------------------- */

export async function createAnalysis(
  deps: PipelineDeps,
  input: { url: string; ownerHash: string; ipHash: string },
): Promise<{ id: string; reused: boolean }> {
  // Cheap syntax check before spending a rate-limit token or a DNS lookup.
  const parsed = parseWebsiteUrl(input.url);
  if (!parsed.success) {
    throw new AppError(/private|local/i.test(parsed.error) ? "unsafe_url" : "invalid_url", parsed.error);
  }

  const limits = getLimits();
  const checks = [
    { key: "create:global", window: 86_400, limit: limits.globalDaily, code: "budget_exceeded" as const },
    { key: `create:ip:${input.ipHash}`, window: 3_600, limit: limits.perIpHourly, code: "rate_limited" as const },
    { key: `create:owner:${input.ownerHash.slice(0, 32)}`, window: 3_600, limit: limits.perSessionHourly, code: "rate_limited" as const },
  ];
  for (const check of checks) {
    const result = await deps.store.consumeRateLimit(check.key, check.window, check.limit);
    if (!result.allowed) {
      throw new AppError(check.code, `${check.key} exceeded`, { retryAfterSeconds: result.retryAfterSeconds });
    }
  }

  const website = await resolveSafeWebsite(input.url, deps.lookup);
  return deps.store.createOrReuse({
    ownerHash: input.ownerHash,
    submittedUrl: input.url.trim().slice(0, 2048),
    normalizedUrl: website.url,
    domain: website.hostname,
    dedupeWindowSeconds: limits.dedupeWindowSeconds,
  });
}

/* ----------------------------------------------------------------------------
 * Read
 * ------------------------------------------------------------------------- */

export async function buildSnapshot(store: AnalysisStore, record: AnalysisRecord): Promise<AnalysisSnapshot> {
  const readCompleted = record.stages.some((stage) => stage.stage === "read_website" && stage.status === "completed");
  const [sources, intelligence, coverage, research] = await Promise.all([
    readCompleted ? store.getSources(record.id) : Promise.resolve([]),
    store.getIntelligence(record.id),
    readCompleted ? store.getCoverage(record.id) : Promise.resolve(null),
    record.status === "completed" ? store.getResearch(record.id, "prospects") : Promise.resolve(null),
  ]);
  const homepage = sources.find((source) => source.pageType === "homepage");
  return {
    id: record.id,
    submittedUrl: record.submittedUrl,
    normalizedUrl: record.normalizedUrl,
    domain: record.domain,
    status: record.status,
    currentStage: record.currentStage,
    createdAt: record.createdAt,
    completedAt: record.completedAt,
    error: record.error,
    stages: toStageViews(record.stages),
    sources: sources.map((source) => ({
      key: source.key,
      url: source.url,
      title: source.title,
      pageType: source.pageType,
      truncated: source.truncated,
    })),
    screenshotUrl: homepage?.screenshotUrl ?? null,
    homepage: homepage
      ? {
          url: homepage.url,
          title: homepage.title,
          description: homepage.description,
          firstHeading: homepage.headings[0]?.replace(/\s+/g, " ").trim() || null,
          screenshotUrl: homepage.screenshotUrl,
          extractedAt: homepage.extractedAt,
          hero: homepage.hero ?? null,
        }
      : null,
    profile: intelligence.profile,
    website: intelligence.website,
    customers: intelligence.customers,
    coverage,
    research: research ? toResearchView(research) : null,
    persistence: store.kind,
  };
}

export async function getAnalysis(deps: PipelineDeps, id: string, ownerHash: string): Promise<AnalysisSnapshot> {
  const record = await deps.store.getForOwner(id, ownerHash);
  if (!record) throw new AppError("not_found", `analysis ${id}`);
  return buildSnapshot(deps.store, record);
}

/* ----------------------------------------------------------------------------
 * Advance
 * ------------------------------------------------------------------------- */

function nextStageAfter(stage: ImplementedStageId): StageId | null {
  const index = IMPLEMENTED_STAGE_IDS.indexOf(stage);
  return IMPLEMENTED_STAGE_IDS[index + 1] ?? null;
}

async function runStage(deps: PipelineDeps, record: AnalysisRecord, stage: ImplementedStageId, deadline: number) {
  const { store } = deps;
  switch (stage) {
    case "read_website": {
      // Re-check DNS at run time: the domain may resolve differently than at submission.
      const website = await resolveSafeWebsite(record.normalizedUrl, deps.lookup);
      const result = await (deps.extract ?? extractWebsite)(website, { lookup: deps.lookup, deadline });
      await store.saveSources(record.id, result.sources, result.coverage);
      if (result.skippedPages.length > 0) {
        (deps.log ?? defaultLog)("skipped sub-pages", { analysisId: record.id, skipped: result.skippedPages });
      }
      return;
    }
    case "understand_product": {
      const sources = await store.getSources(record.id);
      if (sources.length === 0) throw new AppError("internal", "No sources for product understanding");
      const { profile, website, usage, quality } = await (deps.generateProfile ?? generateProductUnderstanding)(
        record.normalizedUrl,
        sources,
        { deadline },
      );
      if (quality && (quality.adjustments.length > 0 || quality.claimInterventions > 0)) {
        (deps.log ?? defaultLog)("analysis adjusted", {
          analysisId: record.id,
          claimInterventions: quality.claimInterventions,
          adjustments: quality.adjustments.map((item) => item.rule),
        });
      }
      await store.saveProfile(record.id, { profile, website, usage, schemaVersion: PROFILE_SCHEMA_VERSION });
      return;
    }
    case "identify_customers": {
      const [sources, intelligence] = await Promise.all([store.getSources(record.id), store.getIntelligence(record.id)]);
      if (!intelligence.profile) throw new AppError("internal", "No product profile for customer identification");
      const { customers, usage } = await (deps.generateCustomers ?? generateCustomerInsights)(
        record.normalizedUrl,
        intelligence.profile,
        sources,
        { deadline },
      );
      await store.saveCustomers(record.id, { customers, usage });
      return;
    }
  }
}

export async function advanceAnalysis(
  deps: PipelineDeps,
  id: string,
  ownerHash: string,
  options: { retry?: boolean } = {},
): Promise<AdvanceResponse> {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? 55_000);
  const log = deps.log ?? defaultLog;

  let record = await store.getForOwner(id, ownerHash);
  if (!record) throw new AppError("not_found", `analysis ${id}`);

  if (options.retry) {
    const failed = record.stages.find((stage) => stage.status === "failed");
    if (failed && canRetry(failed)) {
      await store.retryStage(id, failed.stage, MAX_STAGE_ATTEMPTS);
      record = (await store.getForOwner(id, ownerHash)) ?? record;
    }
  }

  const action = nextAction(record.stages, new Date(now()));

  if (action.kind === "abandon") {
    const stale = record.stages.find((stage) => stage.stage === action.stage);
    const error: StageError = { ...new AppError("internal", "stage lease expired").toStageError(), retryable: false };
    await store.finishStage(id, action.stage, stale?.attempts ?? 0, { error, nextStage: null });
    record = (await store.getForOwner(id, ownerHash)) ?? record;
    return { outcome: "idle", analysis: await buildSnapshot(store, record) };
  }

  if (action.kind !== "run") {
    return { outcome: action.kind === "busy" ? "busy" : "idle", analysis: await buildSnapshot(store, record) };
  }

  const stage = action.stage as ImplementedStageId;
  const attempt = await store.claimStage(id, stage, STAGE_LEASE_SECONDS, MAX_STAGE_ATTEMPTS);
  if (attempt === null) {
    // Another request claimed it first.
    record = (await store.getForOwner(id, ownerHash)) ?? record;
    return { outcome: "busy", analysis: await buildSnapshot(store, record) };
  }

  let stageError: StageError | null = null;
  try {
    await runStage(deps, record, stage, deadline);
  } catch (error) {
    const appError = toAppError(error);
    log("stage failed", { analysisId: id, stage, attempt, code: appError.code, detail: appError.detail });
    stageError = appError.toStageError();
    if (attempt >= MAX_STAGE_ATTEMPTS) stageError = { ...stageError, retryable: false };
  }

  const finished = await store.finishStage(id, stage, attempt, {
    error: stageError,
    nextStage: stageError ? null : nextStageAfter(stage),
  });
  if (!finished) log("stage result discarded: claim lost", { analysisId: id, stage, attempt });

  record = (await store.getForOwner(id, ownerHash)) ?? record;
  return { outcome: "ran", analysis: await buildSnapshot(store, record) };
}
