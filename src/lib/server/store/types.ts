import type { StageError } from "@/lib/analysis/errors";
import type { StageId } from "@/lib/analysis/stages";
import type { AnalysisRecord } from "@/lib/analysis/types";
import type { Coverage } from "@/lib/intelligence/coverage";
import type { FounderContext } from "@/lib/intelligence/opportunities";
import type { ResearchStatus, ResearchStep } from "@/lib/intelligence/prospects";
import type { CustomerInsights, LlmUsage, ProductProfile, WebsiteAssessment } from "@/lib/intelligence/schema";
import type { ExtractedSource } from "@/lib/server/extraction/website";

export type CreateAnalysisInput = {
  ownerHash: string;
  submittedUrl: string;
  normalizedUrl: string;
  /** The website's hostname. Its registrable domain decides the workspace (lib/workspace/domain). */
  domain: string;
  dedupeWindowSeconds: number;
};

export type StoredIntelligence = {
  profile: ProductProfile | null;
  /** Null for analyses made before schema version 2. */
  website: WebsiteAssessment | null;
  customers: CustomerInsights | null;
};

export type SavedProfile = {
  profile: ProductProfile;
  website: WebsiteAssessment;
  usage: LlmUsage;
  schemaVersion: number;
};

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };

export type ResearchKind = "prospects" | "market" | "opportunities";

/** One research run as stored. `state` and `result` are validated by the research module on read. */
export type ResearchRun = {
  analysisId: string;
  kind: ResearchKind;
  status: ResearchStatus;
  step: ResearchStep;
  stepAttempts: number;
  leaseExpiresAt: string | null;
  state: Record<string, unknown>;
  result: unknown;
  error: StageError | null;
  createdAt: string;
  updatedAt: string;
  /**
   * New every time the run starts or restarts. Keys the run's spend ledger.
   * Null only when the spend-ledger migration hasn't been applied.
   */
  runId: string | null;
};

export type ResearchUpdate = {
  status: "queued" | "completed" | "failed";
  step: ResearchStep;
  state: Record<string, unknown>;
  result: unknown;
  resultVersion: number | null;
  error: StageError | null;
  /** True when the step made progress, so its retry counter starts again. */
  resetAttempts: boolean;
};

/**
 * Persistence for the analysis pipeline. Every read that leaves the server
 * goes through `getForOwner`, which requires the owner's session hash, so an
 * analysis ID on its own grants nothing.
 */
export interface AnalysisStore {
  readonly kind: "supabase" | "memory";

  /** Creates an analysis, or returns the owner's recent non-failed one for the same URL. */
  createOrReuse(input: CreateAnalysisInput): Promise<{ id: string; reused: boolean }>;

  getForOwner(id: string, ownerHash: string): Promise<AnalysisRecord | null>;

  /**
   * Atomically moves a stage to running if it is pending (or its lease has
   * expired) and attempts remain. Returns the attempt number, which must be
   * passed to `finishStage`, or null if someone else holds it.
   */
  claimStage(id: string, stage: StageId, leaseSeconds: number, maxAttempts: number): Promise<number | null>;

  /** Completes or fails a stage, only if `attempt` still holds the claim. */
  finishStage(
    id: string,
    stage: StageId,
    attempt: number,
    outcome: { error: StageError | null; nextStage: StageId | null },
  ): Promise<boolean>;

  /** Moves a retryable failed stage back to pending. */
  retryStage(id: string, stage: StageId, maxAttempts: number): Promise<boolean>;

  saveSources(id: string, sources: ExtractedSource[], coverage?: Coverage): Promise<void>;
  /** Null for analyses made before coverage was recorded. */
  getCoverage(id: string): Promise<Coverage | null>;
  getSources(id: string): Promise<ExtractedSource[]>;

  saveProfile(id: string, data: SavedProfile): Promise<void>;
  saveCustomers(id: string, data: { customers: CustomerInsights; usage: LlmUsage }): Promise<void>;
  getIntelligence(id: string): Promise<StoredIntelligence>;

  /* Founder context. Callers must have read the analysis with getForOwner first. */

  /** Null when the founder hasn't added any (or the column isn't migrated yet). */
  getFounderContext(analysisId: string): Promise<FounderContext | null>;
  saveFounderContext(analysisId: string, context: FounderContext): Promise<void>;

  /* Research. Callers must have read the analysis with getForOwner first. */

  getResearch(analysisId: string, kind: ResearchKind): Promise<ResearchRun | null>;
  /** Creates a run, or resets a failed one. False when a run already exists. */
  startResearch(analysisId: string, kind: ResearchKind): Promise<boolean>;
  /** Restarts a completed or failed run (a paid refresh) with a fresh run id and budget. */
  restartResearch(analysisId: string, kind: ResearchKind): Promise<boolean>;
  /** Leases the current step; returns a token, or null. Marks the run failed when attempts are used up. */
  claimResearch(analysisId: string, kind: ResearchKind, leaseSeconds: number, maxAttempts: number): Promise<string | null>;
  /** Saves a step outcome if `token` still holds the lease. */
  saveResearch(analysisId: string, kind: ResearchKind, token: string, update: ResearchUpdate): Promise<boolean>;
  /**
   * Saves a running step's state mid-step, so verified findings can be shown
   * before the step ends. Only while `token` holds an unexpired lease; the
   * lease, step and status are left unchanged. False when the lease is gone.
   */
  checkpointResearch?(analysisId: string, kind: ResearchKind, token: string, state: Record<string, unknown>): Promise<boolean>;

  /** Shared cache of public web data. Never owner data. */
  getCached(key: string): Promise<unknown | null>;
  putCached(key: string, value: unknown, ttlSeconds: number): Promise<void>;

  /** Fixed-window counter shared across serverless instances. */
  consumeRateLimit(key: string, windowSeconds: number, limit: number): Promise<RateLimitResult>;

  /**
   * Atomically reserves one unit of a run's paid spend of `kind`, if fewer
   * than `cap` are already reserved. Persistent and keyed by run, with no time
   * window: it survives midnight, crashes, expired leases, concurrent
   * workers, retried steps and the browser going away.
   */
  reserveRunSpend(runId: string, kind: string, cap: number): Promise<boolean>;
  /** Atomically reserves a conservative cost estimate before a paid call. */
  reserveRunBudget(runId: string, microUsd: number, capMicroUsd: number): Promise<boolean>;
}
