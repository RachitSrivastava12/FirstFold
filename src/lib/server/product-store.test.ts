import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { claimResearchAccess, entitlement, refundFailedResearch } from "@/lib/server/product-store";

// Local fallback exercises the entitlement contract. Atomicity and webhook
// idempotency still require the SQL functions to be tested against Postgres.
describe("research access", () => {
  it("grants one free run, resumes without charging and refunds a failed run", async () => {
    const owner = "a".repeat(32) + randomUUID().replaceAll("-", "");
    const first = randomUUID();
    const second = randomUUID();
    expect(await claimResearchAccess(first, owner)).toBe("free");
    expect(await claimResearchAccess(first, owner)).toBe("existing");
    expect(await claimResearchAccess(second, owner)).toBe("exhausted");
    expect((await entitlement(owner)).freeResearchUsed).toBe(true);
    await refundFailedResearch(first, owner);
    expect((await entitlement(owner)).freeResearchUsed).toBe(false);
    expect(await claimResearchAccess(second, owner)).toBe("free");
  });
});

describe("Explorer tracker cap (in-memory store)", () => {
  it("counts active saves only, so dismissing never uses a slot", async () => {
    const { saveTracked, countActiveTracked } = await import("@/lib/server/product-store");
    const owner = `cap-${Math.random()}`;
    for (const id of ["opp-00001", "opp-00002", "opp-00003"]) await saveTracked("a1", owner, { opportunityId: id, status: "saved", notes: "", draft: "" });
    await expect(saveTracked("a1", owner, { opportunityId: "opp-00004", status: "saved", notes: "", draft: "" })).rejects.toMatchObject({ code: "upgrade_required", detail: expect.stringMatching(/three opportunities/) });
    await saveTracked("a1", owner, { opportunityId: "opp-00005", status: "dismissed", notes: "", draft: "" });
    await saveTracked("a1", owner, { opportunityId: "opp-00001", status: "dismissed", notes: "", draft: "" });
    expect(await countActiveTracked(owner)).toBe(2);
    await saveTracked("a1", owner, { opportunityId: "opp-00004", status: "saved", notes: "", draft: "" });
    await expect(saveTracked("a1", owner, { opportunityId: "opp-00001", status: "saved", notes: "", draft: "" })).rejects.toThrow(/three opportunities/);
  });
});
