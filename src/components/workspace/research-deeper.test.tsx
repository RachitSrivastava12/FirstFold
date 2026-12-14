// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResearchDeeper } from "@/components/workspace/research-deeper";
import type { ResearchDeeperState } from "@/lib/workspace/research-deeper-state";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

const ID = "6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70";
const founder = (overrides: Partial<ResearchDeeperState> = {}): ResearchDeeperState => ({
  entitlement: { founderPass: true, refreshesRemaining: 7, freeResearchUsed: false, legacyCreditsConverted: 0 },
  workspace: { active: true, includedRunUsed: true, refreshAvailableAt: null },
  status: "completed",
  ...overrides,
});

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
  refresh.mockReset();
});

describe("Research deeper", () => {
  it("shows the credit balance and charges nothing until the cost is confirmed", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ research: { status: "queued" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<ResearchDeeper analysisId={ID} state={founder()} page="intelligence" productName="Acme" />);

    await user.click(screen.getByRole("button", { name: /Research deeper.*7 research credits/ }));
    await user.click(screen.getByRole("button", { name: /Compare competitor pricing/ }));
    expect(screen.getByRole("button", { name: "Pricing" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Review and start" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Use 1 research credit?")).toBeTruthy();
    expect(screen.getByText(/You’ll have 6 research credits left/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Use 1 credit and start" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/analyses/${ID}/opportunities`);
    expect(JSON.parse(init.body as string)).toEqual({ action: "refresh", focus: { objective: "Compare competitor pricing and plans.", areas: ["pricing", "competitors"] } });
    expect(push).toHaveBeenCalledWith(`/analyse/${ID}/opportunities`);
  });

  it("explains a cooldown and offers no way to start", async () => {
    const user = userEvent.setup();
    render(<ResearchDeeper analysisId={ID} state={founder({ workspace: { active: true, includedRunUsed: true, refreshAvailableAt: new Date(Date.now() + 3_600_000).toISOString() } })} page="opportunities" productName="Acme" />);
    await user.click(screen.getByRole("button", { name: /Research deeper/ }));
    expect(screen.getByText(/researched in the last 24 hours\. New research is available/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review and start" })).toBeNull();
  });

  it("does not start while research is already running", async () => {
    const user = userEvent.setup();
    render(<ResearchDeeper analysisId={ID} state={founder({ status: "running" })} page="overview" productName="Acme" />);
    await user.click(screen.getByRole("button", { name: /Run full research/ }));
    expect(screen.getByText(/already running/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review and start" })).toBeNull();
  });

  it("offers Explorer the upgrade instead of a paid run", async () => {
    const user = userEvent.setup();
    render(<ResearchDeeper analysisId={ID} state={founder({ entitlement: { founderPass: false, refreshesRemaining: 0, freeResearchUsed: true, legacyCreditsConverted: 0 } })} page="opportunities" productName="Acme" />);
    await user.click(screen.getByRole("button", { name: /Research deeper/ }));
    expect(screen.getByText(/Founder Pass adds ten research credits/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Review and start" })).toBeNull();
  });
});
