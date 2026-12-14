import type { StageError } from "@/lib/analysis/errors";
import type { ResearchStep } from "@/lib/intelligence/prospects";
import { toAppError, type AppError } from "@/lib/server/app-error";
import type { AnalysisStore, ResearchKind, ResearchRun } from "@/lib/server/store/types";

/**
 * The one way a research step runs, for every research kind.
 *
 * 1. Atomically lease the run's current step (one worker at a time; an
 *    expired lease can be taken over, and the stale worker's save is then
 *    refused by the store).
 * 2. Run the step against a mutable copy of the persisted state.
 * 3. Save the outcome only if the lease is still held. Progress made before
 *    a failure is saved too, so a retry continues instead of starting over.
 *
 * Retryable failures put the run back in the queue until the step has used
 * its attempts; non-retryable ones (bad configuration) fail it at once. A
 * failed run never changes the analysis it belongs to.
 */

export type StepOutcome<S> = {
  step: ResearchStep;
  state: S;
  /** Set on the final step. */
  result?: unknown;
  resultVersion?: number;
};

export type LeasedStepOptions<S> = {
  store: AnalysisStore;
  analysisId: string;
  kind: ResearchKind;
  leaseSeconds: number;
  maxAttempts: number;
  /** Validates persisted state; invalid state starts empty. */
  parseState: (raw: unknown) => S;
  /** State to persist when the run completes (drop working data). */
  finalState?: (state: S) => S;
  /** `checkpoint` saves the state mid-step while the lease holds (best effort; never throws). */
  runStep: (step: ResearchStep, state: S, run: ResearchRun, checkpoint: (state: S) => Promise<void>) => Promise<StepOutcome<S>>;
  log?: (message: string, details: Record<string, unknown>) => void;
};

export function researchError(error: AppError): StageError {
  const base = { ...error.toStageError(), retryable: error.code !== "config_missing" };
  // Inside a run this is the run's own spending cap (or a provider's credits), not the site-wide daily limit.
  if (error.code === "budget_exceeded") return { ...base, message: "This research run reached its spending limit before it could verify anything." };
  return base;
}

/** Runs the run's next step if it is due and unleased. Returns the run as stored afterwards. */
export async function advanceLeasedRun<S extends Record<string, unknown>>(options: LeasedStepOptions<S>): Promise<ResearchRun | null> {
  const { store, analysisId, kind } = options;
  const log = options.log ?? ((message, details) => console.error(`[research:${kind}] ${message}`, details));
  const before = await store.getResearch(analysisId, kind);
  if (!before || before.status === "completed" || before.status === "failed") return before;

  const token = await store.claimResearch(analysisId, kind, options.leaseSeconds, options.maxAttempts);
  if (!token) return store.getResearch(analysisId, kind);
  const run = await store.getResearch(analysisId, kind);
  if (!run) return null;
  // Unreadable saved state fails the step like any other error, instead of throwing past the lease.
  let state = (run.state ?? {}) as S;
  let outcome: StepOutcome<S>;
  try {
    state = options.parseState(run.state);
    const checkpoint = async (current: S) => {
      if (!store.checkpointResearch) return;
      try {
        await store.checkpointResearch(analysisId, kind, token, current);
      } catch (error) {
        log("checkpoint failed", { analysisId, step: run.step, code: toAppError(error).code });
      }
    };
    outcome = await options.runStep(run.step, state, run, checkpoint);
  } catch (error) {
    const appError = toAppError(error);
    log("step failed", { analysisId, step: run.step, attempt: run.stepAttempts, code: appError.code, detail: appError.detail });
    const fatal = !appError.retryable || run.stepAttempts >= options.maxAttempts;
    await store.saveResearch(analysisId, kind, token, {
      status: fatal ? "failed" : "queued",
      step: run.step,
      state,
      result: null,
      resultVersion: null,
      error: fatal ? researchError(appError) : null,
      resetAttempts: false,
    });
    return store.getResearch(analysisId, kind);
  }

  const done = outcome.step === "done";
  const saved = await store.saveResearch(analysisId, kind, token, {
    status: done ? "completed" : "queued",
    step: outcome.step,
    state: done && options.finalState ? options.finalState(outcome.state) : outcome.state,
    result: outcome.result ?? null,
    resultVersion: outcome.result ? (outcome.resultVersion ?? null) : null,
    error: null,
    resetAttempts: true,
  });
  if (!saved) log("step result discarded: lease lost", { analysisId, step: run.step });
  return store.getResearch(analysisId, kind);
}
