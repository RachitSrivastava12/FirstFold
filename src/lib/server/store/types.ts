import type { StageError } from "@/lib/analysis/errors";
import type { StageId } from "@/lib/analysis/stages";
import type { AnalysisRecord } from "@/lib/analysis/types";
import type { CustomerInsights, LlmUsage, ProductProfile, WebsiteAssessment } from "@/lib/intelligence/schema";
import type { ExtractedSource } from "@/lib/server/extraction/website";

export type CreateAnalysisInput = {
  ownerHash: string;
  submittedUrl: string;
  normalizedUrl: string;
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

  saveSources(id: string, sources: ExtractedSource[]): Promise<void>;
  getSources(id: string): Promise<ExtractedSource[]>;

  saveProfile(id: string, data: SavedProfile): Promise<void>;
  saveCustomers(id: string, data: { customers: CustomerInsights; usage: LlmUsage }): Promise<void>;
  getIntelligence(id: string): Promise<StoredIntelligence>;

  /** Fixed-window counter shared across serverless instances. */
  consumeRateLimit(key: string, windowSeconds: number, limit: number): Promise<RateLimitResult>;
}
