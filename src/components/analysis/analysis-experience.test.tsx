// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { AnalysisExperience } from "@/components/analysis/analysis-experience";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { fixtureSnapshot } from "@/test/fixtures";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

const advance = vi.fn();
vi.mock("@/lib/analysis", async (original) => ({
  ...(await original<typeof import("@/lib/analysis")>()),
  advanceAnalysis: (...args: unknown[]) => advance(...args),
}));

// The illustration animates SVG with motion; it isn't what's under test.
vi.mock("@/components/analysis/investigation-illustration", () => ({ InvestigationIllustration: () => null }));

function running(): AnalysisSnapshot {
  const done = fixtureSnapshot();
  return {
    ...done,
    status: "running",
    completedAt: null,
    currentStage: "identify_customers",
    customers: null,
    stages: done.stages.map((stage) => (stage.id === "identify_customers" ? { ...stage, status: "pending" } : stage)),
  };
}

beforeEach(() => {
  replace.mockReset();
  advance.mockReset();
});
afterEach(cleanup);

describe("handing over to the workspace", () => {
  it("opens Website Analysis when the last stage completes, exactly once", async () => {
    const snapshot = running();
    advance.mockResolvedValueOnce({ outcome: "ran", analysis: fixtureSnapshot() });
    render(<AnalysisExperience initial={snapshot} />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/analyse/${snapshot.id}/website`));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("doesn't run anything for an analysis that's already complete", async () => {
    const snapshot = fixtureSnapshot();
    render(<AnalysisExperience initial={snapshot} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/analyse/${snapshot.id}/website`));
    expect(advance).not.toHaveBeenCalled();
  });

  it("offers the saved partial results when a later stage fails", async () => {
    const failed = running();
    const snapshot: AnalysisSnapshot = {
      ...failed,
      status: "failed",
      stages: failed.stages.map((stage) =>
        stage.id === "identify_customers"
          ? { ...stage, status: "failed", error: { code: "provider_quota", message: "Try tomorrow.", retryable: true } }
          : stage,
      ),
    };
    const { getByRole } = render(<AnalysisExperience initial={snapshot} />);
    expect(getByRole("link", { name: /See what we found/ }).getAttribute("href")).toBe(`/analyse/${snapshot.id}/website`);
    expect(advance).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
