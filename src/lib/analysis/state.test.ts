import { describe, expect, it } from "vitest";
import { canClaim, canRetry, deriveAnalysisState, initialStageRecords, nextAction, toStageViews } from "@/lib/analysis/state";
import { MAX_STAGE_ATTEMPTS } from "@/lib/analysis/stages";
import type { StageRecord } from "@/lib/analysis/types";

const NOW = new Date("2026-12-12T12:00:00Z");
const future = new Date(NOW.getTime() + 60_000).toISOString();
const past = new Date(NOW.getTime() - 1_000).toISOString();
const retryable = { code: "unreachable" as const, message: "down", retryable: true };

function stages(...patches: Array<Partial<StageRecord>>): StageRecord[] {
  return initialStageRecords().map((record, index) => ({ ...record, ...patches[index] }));
}

describe("nextAction", () => {
  it("starts with reading the website", () => {
    expect(nextAction(stages(), NOW)).toEqual({ kind: "run", stage: "read_website", reclaim: false });
  });

  it("runs stages strictly in order", () => {
    expect(nextAction(stages({ status: "completed" }), NOW)).toMatchObject({ kind: "run", stage: "understand_product" });
    expect(nextAction(stages({ status: "completed" }, { status: "completed" }), NOW)).toMatchObject({
      kind: "run",
      stage: "identify_customers",
    });
  });

  it("waits while another request holds an active lease", () => {
    expect(nextAction(stages({ status: "running", attempts: 1, leaseExpiresAt: future }), NOW)).toEqual({
      kind: "busy",
      stage: "read_website",
    });
  });

  it("re-claims a stage whose request died (expired lease)", () => {
    expect(nextAction(stages({ status: "running", attempts: 1, leaseExpiresAt: past }), NOW)).toEqual({
      kind: "run",
      stage: "read_website",
      reclaim: true,
    });
  });

  it("abandons an expired stage once attempts are exhausted", () => {
    expect(
      nextAction(stages({ status: "running", attempts: MAX_STAGE_ATTEMPTS, leaseExpiresAt: past }), NOW),
    ).toEqual({ kind: "abandon", stage: "read_website" });
  });

  it("stops at a failed stage and never skips past it", () => {
    expect(nextAction(stages({ status: "completed" }, { status: "failed", attempts: 1, error: retryable }), NOW)).toEqual({
      kind: "failed",
      stage: "understand_product",
    });
  });

  it("is done when every implemented stage completed", () => {
    expect(nextAction(stages({ status: "completed" }, { status: "completed" }, { status: "completed" }), NOW)).toEqual({
      kind: "done",
    });
  });
});

describe("deriveAnalysisState", () => {
  it("is queued before anything starts", () => {
    expect(deriveAnalysisState(stages())).toEqual({ status: "queued", currentStage: "read_website", error: null });
  });

  it("is running at the first unfinished stage", () => {
    expect(deriveAnalysisState(stages({ status: "completed" }))).toMatchObject({ status: "running", currentStage: "understand_product" });
  });

  it("fails with the failed stage's error", () => {
    expect(deriveAnalysisState(stages({ status: "failed", error: retryable }))).toEqual({
      status: "failed",
      currentStage: "read_website",
      error: retryable,
    });
  });

  it("completes only when all three stages complete", () => {
    expect(deriveAnalysisState(stages({ status: "completed" }, { status: "completed" })).status).toBe("running");
    expect(deriveAnalysisState(stages({ status: "completed" }, { status: "completed" }, { status: "completed" })).status).toBe(
      "completed",
    );
  });
});

describe("claims and retries", () => {
  it("can claim pending stages and expired leases, not active ones", () => {
    const [pending] = stages();
    expect(canClaim(pending, NOW)).toBe(true);
    expect(canClaim({ ...pending, status: "running", attempts: 1, leaseExpiresAt: future }, NOW)).toBe(false);
    expect(canClaim({ ...pending, status: "running", attempts: 1, leaseExpiresAt: past }, NOW)).toBe(true);
    expect(canClaim({ ...pending, status: "completed" }, NOW)).toBe(false);
    expect(canClaim({ ...pending, attempts: MAX_STAGE_ATTEMPTS }, NOW)).toBe(false);
  });

  it("only retries retryable failures with attempts left", () => {
    const [base] = stages();
    expect(canRetry({ ...base, status: "failed", attempts: 1, error: retryable })).toBe(true);
    expect(canRetry({ ...base, status: "failed", attempts: 1, error: { ...retryable, retryable: false } })).toBe(false);
    expect(canRetry({ ...base, status: "failed", attempts: MAX_STAGE_ATTEMPTS, error: retryable })).toBe(false);
    expect(canRetry({ ...base, status: "completed" })).toBe(false);
  });
});

describe("toStageViews", () => {
  it("shows all six stages, with unbuilt ones as unavailable", () => {
    const views = toStageViews(stages({ status: "completed" }));
    expect(views.map((view) => view.status)).toEqual([
      "completed",
      "pending",
      "pending",
      "unavailable",
      "unavailable",
      "unavailable",
    ]);
  });
});
