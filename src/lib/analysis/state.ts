import type { StageError } from "@/lib/analysis/errors";
import {
  IMPLEMENTED_STAGE_IDS,
  MAX_STAGE_ATTEMPTS,
  STAGES,
  type AnalysisStatus,
  type StageId,
} from "@/lib/analysis/stages";
import type { StageRecord, StageView } from "@/lib/analysis/types";

/**
 * Pure rules for moving an analysis through its stages. Stores call these so
 * the in-memory and Supabase implementations agree, and tests can cover every
 * transition without a database.
 */

export type NextAction =
  | { kind: "run"; stage: StageId; reclaim: boolean }
  | { kind: "busy"; stage: StageId }
  | { kind: "abandon"; stage: StageId }
  | { kind: "failed"; stage: StageId }
  | { kind: "done" };

function leaseActive(record: StageRecord, now: Date): boolean {
  return record.leaseExpiresAt !== null && new Date(record.leaseExpiresAt).getTime() > now.getTime();
}

function orderedImplemented(stages: StageRecord[]): StageRecord[] {
  return IMPLEMENTED_STAGE_IDS.map((id) => {
    const record = stages.find((stage) => stage.stage === id);
    if (!record) throw new Error(`Analysis is missing stage ${id}`);
    return record;
  });
}

/** What should happen next. Stages only run once every earlier stage has completed. */
export function nextAction(stages: StageRecord[], now: Date = new Date()): NextAction {
  for (const record of orderedImplemented(stages)) {
    switch (record.status) {
      case "completed":
        continue;
      case "pending":
        return { kind: "run", stage: record.stage, reclaim: false };
      case "running":
        if (leaseActive(record, now)) return { kind: "busy", stage: record.stage };
        // The request running it died (timeout, crash, deploy). Re-run it if attempts remain.
        return record.attempts < MAX_STAGE_ATTEMPTS
          ? { kind: "run", stage: record.stage, reclaim: true }
          : { kind: "abandon", stage: record.stage };
      case "failed":
        return { kind: "failed", stage: record.stage };
    }
  }
  return { kind: "done" };
}

/** Whether a stage can be claimed right now (the claim itself is atomic in the store). */
export function canClaim(record: StageRecord, now: Date = new Date()): boolean {
  if (record.attempts >= MAX_STAGE_ATTEMPTS) return false;
  if (record.status === "pending") return true;
  return record.status === "running" && !leaseActive(record, now);
}

export function canRetry(record: StageRecord): boolean {
  return record.status === "failed" && (record.error?.retryable ?? false) && record.attempts < MAX_STAGE_ATTEMPTS;
}

/** The analysis-level status implied by its stages. */
export function deriveAnalysisState(stages: StageRecord[]): {
  status: AnalysisStatus;
  currentStage: StageId | null;
  error: StageError | null;
} {
  const ordered = orderedImplemented(stages);
  const failed = ordered.find((stage) => stage.status === "failed");
  if (failed) return { status: "failed", currentStage: failed.stage, error: failed.error };

  const unfinished = ordered.find((stage) => stage.status !== "completed");
  if (!unfinished) return { status: "completed", currentStage: null, error: null };

  const started = ordered.some((stage) => stage.status !== "pending");
  return { status: started ? "running" : "queued", currentStage: unfinished.stage, error: null };
}

/** All six stages for display; unimplemented ones are always "unavailable". */
export function toStageViews(stages: StageRecord[]): StageView[] {
  return STAGES.map((definition) => {
    const record = stages.find((stage) => stage.stage === definition.id);
    if (!definition.implemented || !record) {
      return { id: definition.id, status: "unavailable", attempts: 0, startedAt: null, completedAt: null, error: null };
    }
    return {
      id: definition.id,
      status: record.status,
      attempts: record.attempts,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      error: record.error,
    };
  });
}

export function initialStageRecords(): StageRecord[] {
  return IMPLEMENTED_STAGE_IDS.map((stage) => ({
    stage,
    status: "pending",
    attempts: 0,
    startedAt: null,
    completedAt: null,
    leaseExpiresAt: null,
    error: null,
  }));
}
