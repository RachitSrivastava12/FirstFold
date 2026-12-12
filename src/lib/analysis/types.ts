import type { StageError } from "@/lib/analysis/errors";
import type { AnalysisStatus, StageId, StageStatus, StoredStageStatus } from "@/lib/analysis/stages";
import type { CustomerInsights, ProductProfile } from "@/lib/intelligence/schema";

/** One implemented stage as stored. */
export type StageRecord = {
  stage: StageId;
  status: StoredStageStatus;
  attempts: number;
  startedAt: string | null;
  completedAt: string | null;
  leaseExpiresAt: string | null;
  error: StageError | null;
};

export type AnalysisRecord = {
  id: string;
  submittedUrl: string;
  normalizedUrl: string;
  domain: string;
  status: AnalysisStatus;
  currentStage: StageId | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  error: StageError | null;
  stages: StageRecord[];
};

/** What the browser receives. Never contains extracted page content or owner data. */
export type StageView = {
  id: StageId;
  status: StageStatus;
  attempts: number;
  startedAt: string | null;
  completedAt: string | null;
  error: StageError | null;
};

export type SourceView = {
  key: string;
  url: string;
  title: string | null;
  pageType: string;
};

export type AnalysisSnapshot = {
  id: string;
  submittedUrl: string;
  normalizedUrl: string;
  domain: string;
  status: AnalysisStatus;
  currentStage: StageId | null;
  createdAt: string;
  completedAt: string | null;
  error: StageError | null;
  stages: StageView[];
  sources: SourceView[];
  screenshotUrl: string | null;
  profile: ProductProfile | null;
  customers: CustomerInsights | null;
  /** "memory" only in local development when Supabase isn't configured. */
  persistence: "supabase" | "memory";
};

export type AdvanceOutcome = "ran" | "busy" | "idle";

export type AdvanceResponse = {
  outcome: AdvanceOutcome;
  analysis: AnalysisSnapshot;
};

export type CreateAnalysisResponse = {
  analysisId: string;
  reused: boolean;
};

export type ApiErrorBody = {
  error: { code: string; message: string; title?: string; retryAfterSeconds?: number };
};
