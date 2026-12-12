import { describe, expect, it } from "vitest";
import type { RawAssessment } from "@/lib/server/research/model";
import { rankProspects, verifyProspect } from "@/lib/server/research/model";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";

const candidate = { id: "C1", domain: "cafe.example", websiteUrl: "https://cafe.example/", links: [], hits: 1, pages: [{ id: "C1P1", url: "https://cafe.example/", title: "CafeCo", content: "CafeCo lets restaurant managers schedule weekly shifts and staff swaps online." }] };
const raw: RawAssessment = {
  candidateId: "C1", isCompanyWebsite: true, relationship: "potential_customer", companyName: "CafeCo",
  description: "Scheduling for cafés", segmentIndex: 0, useCase: "Schedule weekly shifts and staff swaps",
  whyItMightBenefit: "Could use a rota tool", evidence: [{ quote: "schedule weekly shifts and staff swaps online", pageId: "C1P1" }],
  signal: { type: "none", quote: "", pageId: "", summary: "", date: "" }, fit: "strong", fitRationale: "Direct workflow",
  approachRole: "Operations manager", outreachAngle: "Shifts", outreachDraft: "Your site describes scheduling weekly shifts and staff swaps. Could a rota tool reduce manual coordination for your team? [Your name]",
};
const context = { segments: ["Cafés"], researchedAt: "2026-12-12T00:00:00Z", publicContact: null, topics: new Set(["shift", "staff", "schedul"]) };
describe("prospect qualification", () => {
  it("keeps a verified workflow but does not invent intent", () => {
    const result = verifyProspect(raw, candidate, context);
    expect("prospect" in result && result.prospect.intent).toBe("unknown");
  });
  it.each(["direct_competitor", "adjacent_competitor", "integration_partner", "existing_customer"] as const)("excludes %s from prospects", relationship => {
    expect(verifyProspect({ ...raw, relationship }, candidate, context)).toEqual({ discard: "competitor_or_vendor" });
  });
  it("rejects a related topic without the actual workflow", () => {
    expect(verifyProspect({ ...raw, useCase: "Send password reset emails" }, candidate, context)).toEqual({ discard: "weak_fit" });
  });
  it("rejects invented company identity and invalid quotation", () => {
    expect(verifyProspect({ ...raw, companyName: "Imaginary Inc" }, candidate, context)).toEqual({ discard: "unverified_identity" });
    expect(verifyProspect({ ...raw, evidence: [{ quote: "we urgently need this product", pageId: "C1P1" }] }, candidate, context)).toEqual({ discard: "no_verified_evidence" });
  });
  it("deduplicates the same domain", () => {
    const result = verifyProspect(raw, candidate, context);
    if (!("prospect" in result)) throw new Error("fixture rejected");
    expect(rankProspects([result, result], 10)).toHaveLength(1);
  });
});
describe("memory research lease", () => {
  it("allows one concurrent claim and rejects a stale worker after expiry", async () => {
    let now = new Date("2026-12-12T00:00:00Z");
    const store = new MemoryAnalysisStore(() => now);
    const { id } = await store.createOrReuse({ submittedUrl: "https://cafe.example", normalizedUrl: "https://cafe.example/", domain: "cafe.example", ownerHash: "owner", dedupeWindowSeconds: 0 });
    expect(await store.getForOwner(id, "other")).toBeNull();
    await store.startResearch(id, "prospects");
    const [first, second] = await Promise.all([store.claimResearch(id, "prospects", 5, 3), store.claimResearch(id, "prospects", 5, 3)]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    now = new Date("2026-12-12T00:00:06Z");
    const update = { status: "queued" as const, step: "search" as const, state: {}, result: null, resultVersion: null, error: null, resetAttempts: true };
    expect(await store.saveResearch(id, "prospects", first!, update)).toBe(false);
    const replacement = await store.claimResearch(id, "prospects", 5, 3);
    expect(replacement).not.toBe(first);
    expect(await store.saveResearch(id, "prospects", first!, update)).toBe(false);
    expect(await store.saveResearch(id, "prospects", replacement!, update)).toBe(true);
  });
});
