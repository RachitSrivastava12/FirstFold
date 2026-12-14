import { beforeEach, describe, expect, it } from "vitest";
import { opportunityPayload } from "@/lib/server/opportunity-access";
import { claimResearch, entitlement, listTracked, resetMemoryProductStore, saveTracked, setMemoryEntitlement, workspaceAnalysisIds } from "@/lib/server/product-store";
import { researchAnalysisId } from "@/lib/server/research-home";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { researchAllowance } from "@/lib/workspace/allowance";

/*
 * Regression: a second website review of a researched domain (or an anonymous
 * review claimed into the account's existing workspace) creates a newer
 * analysis without research. Workspace pages open the newest analysis, and
 * used to show "research not started", an empty tracker and a Founder Pass
 * purchase prompt although the research and saved prospects still existed.
 */

const ACCOUNT = "a".repeat(64);
const OTHER = "b".repeat(64);

let store: MemoryAnalysisStore;

async function review(owner: string, domain = "sendurl.to") {
  // A dedupe window of 0 forces a new website review, as re-analysing a day later does.
  const { id } = await store.createOrReuse({ ownerHash: owner, submittedUrl: domain, normalizedUrl: `https://${domain}/`, domain, dedupeWindowSeconds: 0 });
  return id;
}

/** Research paid for and started on an analysis, with one saved prospect, as on Dec 13. */
async function research(analysisId: string, owner: string) {
  expect(await claimResearch(analysisId, owner, false)).toBe("included");
  await store.startResearch(analysisId, "opportunities");
  await saveTracked(analysisId, owner, { opportunityId: "prospect-0001", status: "contacted", notes: "spoke to them", draft: "" });
}

beforeEach(() => {
  resetMemoryProductStore();
  store = new MemoryAnalysisStore();
});

describe("research stays with its workspace across website reviews", () => {
  it("reopening a researched workspace after a second review restores its research and tracker", async () => {
    setMemoryEntitlement(ACCOUNT, { founderPass: true, refreshesRemaining: 10 });
    const first = await review(ACCOUNT);
    await research(first, ACCOUNT);
    const second = await review(ACCOUNT);
    expect(second).not.toBe(first);

    const home = await researchAnalysisId(store, second, ACCOUNT);
    expect(home).toBe(first);
    const payload = await opportunityPayload(store, home, ACCOUNT);
    expect(payload.research).not.toBeNull();
    expect(await listTracked(home, ACCOUNT)).toHaveLength(1);
  });

  it("keeps every website review in one workspace, newest first", async () => {
    const first = await review(ACCOUNT);
    const second = await review(ACCOUNT);
    const third = await review(ACCOUNT);
    expect(await workspaceAnalysisIds(first, ACCOUNT)).toEqual([third, second, first]);
  });

  it("uses an analysis's own research when it has some", async () => {
    setMemoryEntitlement(ACCOUNT, { founderPass: true, refreshesRemaining: 10 });
    const first = await review(ACCOUNT);
    await research(first, ACCOUNT);
    const second = await review(ACCOUNT);
    await store.startResearch(second, "opportunities");
    expect(await researchAnalysisId(store, second, ACCOUNT)).toBe(second);
    expect(await researchAnalysisId(store, first, ACCOUNT)).toBe(first);
  });

  it("gives the same answer on every visit (sign-out and sign-in keep the same account owner)", async () => {
    const first = await review(ACCOUNT);
    await research(first, ACCOUNT);
    const claimed = await review(ACCOUNT);
    const visits = await Promise.all([1, 2, 3].map(() => researchAnalysisId(store, claimed, ACCOUNT)));
    expect(new Set(visits)).toEqual(new Set([first]));
    expect(await listTracked(first, ACCOUNT)).toEqual([expect.objectContaining({ opportunityId: "prospect-0001", status: "contacted" })]);
  });

  it("falls back to the analysis itself when the workspace has no research", async () => {
    const first = await review(ACCOUNT);
    const second = await review(ACCOUNT);
    expect(await researchAnalysisId(store, second, ACCOUNT)).toBe(second);
    expect(first).not.toBe(second);
  });
});

describe("plan and credits after a second review", () => {
  it("shows Founder Pass, not an Explorer upgrade, on the re-reviewed workspace", async () => {
    setMemoryEntitlement(ACCOUNT, { founderPass: true, refreshesRemaining: 10 });
    const first = await review(ACCOUNT);
    await research(first, ACCOUNT);
    const second = await review(ACCOUNT);
    const payload = await opportunityPayload(store, await researchAnalysisId(store, second, ACCOUNT), ACCOUNT);
    expect(payload.entitlement.founderPass).toBe(true);
    expect(payload.entitlement.refreshesRemaining).toBe(10);
    // The page shows the existing research (with the credit bar), not a start panel.
    expect(payload.research).not.toBeNull();
    const allowance = researchAllowance(payload.entitlement, payload.workspace);
    expect(allowance.label).not.toMatch(/Free research run/);
  });

  it("does not charge again when start is pressed on the re-reviewed workspace", async () => {
    setMemoryEntitlement(ACCOUNT, { founderPass: true, refreshesRemaining: 10 });
    const first = await review(ACCOUNT);
    await research(first, ACCOUNT);
    const second = await review(ACCOUNT);
    // The route resolves to the research analysis, whose run already exists.
    const home = await researchAnalysisId(store, second, ACCOUNT);
    expect(await store.getResearch(home, "opportunities")).not.toBeNull();
    expect(await claimResearch(home, ACCOUNT, false)).toBe("existing");
    expect((await entitlement(ACCOUNT)).refreshesRemaining).toBe(10);
  });

  it("reading and resolving never start research or spend credits", async () => {
    setMemoryEntitlement(ACCOUNT, { founderPass: true, refreshesRemaining: 10 });
    const first = await review(ACCOUNT);
    const second = await review(ACCOUNT);
    await researchAnalysisId(store, second, ACCOUNT);
    await opportunityPayload(store, second, ACCOUNT);
    expect(await store.getResearch(first, "opportunities")).toBeNull();
    expect(await store.getResearch(second, "opportunities")).toBeNull();
    expect((await entitlement(ACCOUNT)).refreshesRemaining).toBe(10);
  });
});

describe("isolation", () => {
  it("never resolves to another account's research for the same domain", async () => {
    const theirs = await review(OTHER);
    await research(theirs, OTHER);
    const mine = await review(ACCOUNT);
    expect(await researchAnalysisId(store, mine, ACCOUNT)).toBe(mine);
    expect(await workspaceAnalysisIds(mine, ACCOUNT)).toEqual([mine]);
    expect(await listTracked(mine, ACCOUNT)).toEqual([]);
  });

  it("lists nothing for an analysis the caller doesn't own", async () => {
    const theirs = await review(OTHER);
    expect(await workspaceAnalysisIds(theirs, ACCOUNT)).toEqual([]);
  });

  it("keeps different domains of one account apart", async () => {
    const sendurl = await review(ACCOUNT, "sendurl.to");
    await research(sendurl, ACCOUNT);
    setMemoryEntitlement(ACCOUNT, { founderPass: true });
    const resend = await review(ACCOUNT, "resend.com");
    expect(await researchAnalysisId(store, resend, ACCOUNT)).toBe(resend);
  });
});
