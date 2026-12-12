import { describe, expect, it } from "vitest";
import { fixtureSnapshot } from "@/test/fixtures";
import { normalizeHeroSpacing, presentWebsite, readableEvidence } from "@/lib/workspace/website-presentation";

describe("saved website review presentation", () => {
  it("uses the same measured headline for the hero and copy comparison", () => {
    const snapshot = fixtureSnapshot();
    const homepage = { ...snapshot.homepage!, hero: { ...snapshot.homepage!.hero!, headline: "strategy.Let teams act" } };
    const assessment = { ...snapshot.website!, messaging: { ...snapshot.website!.messaging, headline: { ...snapshot.website!.messaging.headline, current: null } } };
    const shown = presentWebsite(assessment, homepage, snapshot.sources);
    expect(shown.firstImpression.headline?.text).toBe("strategy. Let teams act");
    expect(shown.messaging.headline.current?.text).toBe("strategy. Let teams act");
    expect(normalizeHeroSpacing("Node.js is fast")).toBe("Node.js is fast");
  });

  it("removes punctuation-only and malformed saved observations", () => {
    const snapshot = fixtureSnapshot();
    const assessment = { ...snapshot.website!, fixes: [{ ...snapshot.website!.fixes[0], problem: "'", evidence: "“broken quote", verified: true }] };
    const shown = presentWebsite(assessment, snapshot.homepage, snapshot.sources);
    expect(shown.fixes[0].problem).toMatch(/did not preserve a readable observation/);
    expect(shown.fixes[0].evidence).toBeNull();
    expect(shown.fixes[0].verified).toBe(false);
    expect(readableEvidence("'" )).toBe(false);
  });

  it("treats unproven pricing exemption as unassessed or not found", () => {
    const snapshot = fixtureSnapshot();
    const pricing = { ...snapshot.website!.health[0], dimension: "pricing_clarity" as const, status: "not_applicable" as const, finding: "Not applicable", evidence: null, verified: false };
    const assessment = { ...snapshot.website!, health: [...snapshot.website!.health.filter((item) => item.dimension !== "pricing_clarity"), pricing] };
    const unassessed = presentWebsite(assessment, snapshot.homepage, snapshot.sources.filter((source) => source.pageType !== "pricing"));
    expect(unassessed.health.find((item) => item.dimension === "pricing_clarity")?.status).toBe("insufficient_evidence");
    expect(unassessed.health.find((item) => item.dimension === "pricing_clarity")?.finding).toMatch(/not assessed/i);
    const found = presentWebsite(assessment, snapshot.homepage, [...snapshot.sources, { key: "S9", url: "https://example.com/pricing", title: null, pageType: "pricing", truncated: false }]);
    expect(found.health.find((item) => item.dimension === "pricing_clarity")?.finding).toMatch(/not found/i);
  });
});
