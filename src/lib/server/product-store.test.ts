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
