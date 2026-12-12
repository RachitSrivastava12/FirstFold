import { describe, expect, it } from "vitest";
import { sendurlProspects } from "@/app/example/page";

// These six reviewed companies are development regression cases. The frozen
// offline holdout remains separate and is never tuned to these judgments.
describe("SendURL manual review regression", () => {
  it("retains every reviewed identity and commercial judgment", () => {
    expect(Object.fromEntries(sendurlProspects.map(({ name, status }) => [name, status]))).toEqual({
      Ads4Bizz: "Worth a discovery question",
      "Risely Digital": "Needs more research",
      "La Performance": "Worth a discovery question",
      Partnersify: "Do not pitch",
      "Southside Social": "Weak for this pitch",
      "Sense Media": "Needs more research",
    });
  });

  it("keeps compatibility limits and never turns workflow relevance into buying intent", () => {
    for (const item of sendurlProspects) {
      expect(item.url).toMatch(/^https:\/\//);
      expect(item.workflow.length).toBeGreaterThan(20);
      expect(item.fit.length).toBeGreaterThan(30);
      expect(item.next.length).toBeGreaterThan(20);
      expect(`${item.fit} ${item.next}`).not.toMatch(/(?:SendURL|click counts) (?:proves? (?:roi|roas)|fix(?:es)? conversion attribution)|ready to buy/i);
    }
    expect(sendurlProspects.find((item) => item.name === "Partnersify")?.status).toBe("Do not pitch");
    expect(sendurlProspects.find((item) => item.name === "Southside Social")?.fit).toContain("cannot fix conversion attribution");
  });
});
