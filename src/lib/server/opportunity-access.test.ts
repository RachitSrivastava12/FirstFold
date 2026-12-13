import { describe, expect, it } from "vitest";
import type { OpportunityResearch } from "@/lib/intelligence/opportunities";
import { freeSelection, restrictedCounts, visibleOpportunityResult, visibleOpportunityView } from "@/lib/server/opportunity-access";

const opportunity = (id: string, track: "customers" | "demand" | "distribution") => ({ id, track, evidence: [{ url: `https://example.com/${id}` }], account: { contactRoute: { value: "published route" } }, messageDraft: `draft ${id}` });

const profile = { audience: { text: "for active traders", url: "https://alt.example/" }, capabilities: [{ name: "Limit orders", quote: { text: "Set limit orders", url: "https://alt.example/" } }], pricing: { model: "transaction_fee", summary: "1% per trade", quote: { text: "1% fee per trade", url: "https://alt.example/fees" } }, sharedCapabilities: ["Limit orders"], pagesRead: ["https://alt.example/"] };

const research = {
  opportunities: [opportunity("c1", "customers"), opportunity("c2", "customers"), opportunity("c3", "customers"), opportunity("d1", "demand"), opportunity("x1", "distribution")],
  competitors: [{ name: "Alternative", basis: "public", url: "https://alt.example/", profile }, { name: "Founder named", basis: "founder", url: null, profile: null }],
  rejected: [{ url: "https://hidden.example/" }],
  market: {
    painPoints: [{ problem: "slow fills" }, { problem: "high fees" }],
    gaps: [{ observation: "gap" }],
    experiments: [{ title: "one" }, { title: "two" }],
    limitations: [],
  },
} as unknown as OpportunityResearch;

describe("Explorer projection", () => {
  it("shows the best result of each track first", () => {
    expect(freeSelection(research.opportunities).map((item) => item.id)).toEqual(["c1", "d1", "x1"]);
  });

  it("keeps three complete results with evidence, routes and drafts", () => {
    const free = visibleOpportunityResult(research, false);
    expect(free.opportunities.map((item) => item.id)).toEqual(["c1", "d1", "x1"]);
    expect(free.opportunities[0].account).toEqual(research.opportunities[0].account);
    expect(free.opportunities.every((item) => item.messageDraft)).toBe(true);
    expect(free.rejected).toEqual([]);
  });

  it("lists every competitor but withholds capabilities and pricing", () => {
    const free = visibleOpportunityResult(research, false);
    expect(free.competitors.map((item) => item.name)).toEqual(["Alternative", "Founder named"]);
    expect(free.competitors[0].profile?.audience?.text).toBe("for active traders");
    expect(free.competitors[0].profile?.capabilities).toEqual([]);
    expect(free.competitors[0].profile?.pricing.quote).toBeNull();
    expect(JSON.stringify(free)).not.toContain("1% per trade");
  });

  it("limits market synthesis and counts what is hidden without describing it", () => {
    const free = visibleOpportunityResult(research, false);
    expect(free.market?.painPoints).toHaveLength(1);
    expect(free.market?.gaps).toEqual([]);
    expect(free.market?.experiments).toHaveLength(1);
    expect(restrictedCounts(research, false)).toEqual({ opportunities: 2, painPoints: 1, gaps: 1, experiments: 1, competitorDetails: true });
    expect(JSON.stringify(free)).not.toContain("high fees");
  });

  it("gives Founder Pass everything", () => {
    expect(visibleOpportunityResult(research, true)).toBe(research);
    expect(restrictedCounts(research, true).opportunities).toBe(0);
  });
});

describe("results shown while research runs", () => {
  const view = (findings: OpportunityResearch["opportunities"]) => ({
    status: "running", phase: "read", startedAt: "", updatedAt: "", working: true, error: null, result: null,
    progress: { competitors: 0, queriesPlanned: 0, queriesRun: 0, sourcesFound: 0, sourcesToRead: 0, sourcesRead: 0, sourcesAssessed: 0, sourcesSelected: 0 },
    live: { strategy: null, developerAudience: false, competitors: research.competitors, substitutes: [], findings, pain: [{ key: "a", url: "https://p.example/1", title: null, author: null, publishedAt: null, excerpt: "one" }, { key: "b", url: "https://p.example/2", title: null, author: null, publishedAt: null, excerpt: "two" }] },
  }) as unknown as Parameters<typeof visibleOpportunityView>[0];

  it("applies the Explorer preview to live findings, pain and competitor details", () => {
    const free = visibleOpportunityView(view(research.opportunities), false)!;
    expect(free.live!.findings.map((item) => item.id)).toEqual(["c1", "d1", "x1"]);
    expect(free.live!.pain).toHaveLength(1);
    expect(JSON.stringify(free)).not.toContain("1% per trade");
    expect(JSON.stringify(free)).not.toContain("draft c2");
  });

  it("shows Founder Pass everything", () => {
    expect(visibleOpportunityView(view(research.opportunities), true)!.live!.findings).toHaveLength(5);
  });
});
