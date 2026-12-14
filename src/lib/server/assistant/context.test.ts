import { describe, expect, it } from "vitest";
import type { Opportunity } from "@/lib/intelligence/opportunities";
import { buildAssistantContext, CONTEXT_MAX_CHARS } from "@/lib/server/assistant/context";
import { NOTHING_RESTRICTED, type OpportunityPayload } from "@/lib/server/opportunity-access";
import { NO_ENTITLEMENT } from "@/lib/server/product-store";
import { fixtureSnapshot } from "@/test/fixtures";

const item = (id: string, name: string, extra = ""): Opportunity =>
  ({
    id,
    track: "customers",
    label: "strong_fit",
    subject: { name, kind: "company", url: `https://${id}.example/`, identity: "named_on_own_site" },
    summary: `${name} summary ${extra}`,
    evidence: [{ url: `https://${id}.example/e`, excerpt: `${name} excerpt ${extra}`, publishedAt: null }],
    fitExplanation: `fit ${name}`,
    uncertainties: ["u"],
    action: { summary: "act", caution: null },
    messageDraft: `DRAFT-${id}`,
    demand: null,
    account: null,
    channel: null,
  }) as unknown as Opportunity;

function payload(opportunities: Opportunity[]): OpportunityPayload {
  return {
    research: { status: "completed", phase: "done", startedAt: "", updatedAt: "", progress: {}, working: false, error: null, live: null, result: { generatedAt: "2026-12-13", completeness: "complete", opportunities, competitors: [], substitutes: [], market: null } },
    entitlement: NO_ENTITLEMENT,
    workspace: null,
    restricted: NOTHING_RESTRICTED,
    hiddenCount: 0,
  } as unknown as OpportunityPayload;
}

const base = { snapshot: fixtureSnapshot(), tracked: [], founder: null };

describe("assistant context selection", () => {
  it("leads with the website review on the Website page and with prospects on Opportunities", () => {
    const research = payload([item("a1", "Acme Cafe")]);
    const website = buildAssistantContext({ ...base, page: "website", question: "help", payload: research });
    expect(website.indexOf("## Website review")).toBeLessThan(website.indexOf("## Verified opportunities"));
    const opportunities = buildAssistantContext({ ...base, page: "opportunities", question: "help", payload: research });
    expect(opportunities.indexOf("## Verified opportunities")).toBeLessThan(opportunities.indexOf("## Website review"));
  });

  it("pulls the section a question is about forward", () => {
    const context = buildAssistantContext({ ...base, page: "tracker", question: "Rewrite my homepage headline", payload: payload([]) });
    expect(context.indexOf("## Website review")).toBeLessThan(context.indexOf("## Tracker"));
  });

  it("gives a prospect named in the question full detail, first", () => {
    const list = [item("a1", "Alpha Cafe"), item("b2", "Bravo Bistro"), item("c3", "Charlie Diner")];
    const context = buildAssistantContext({ ...base, page: "intelligence", question: "Draft outreach for Charlie Diner", payload: payload(list) });
    expect(context.indexOf("### Charlie Diner")).toBeLessThan(context.indexOf("### Alpha Cafe"));
    expect(context).toContain("DRAFT-c3");
    expect(context).not.toContain("DRAFT-a1");
  });

  it("stays within the context budget however much research exists", () => {
    const many = Array.from({ length: 60 }, (_, index) => item(`id${index}xx`, `Company ${index}`, "x".repeat(600)));
    const context = buildAssistantContext({ ...base, page: "opportunities", question: "?", payload: payload(many) });
    expect(context.length).toBeLessThanOrEqual(CONTEXT_MAX_CHARS);
    expect(context).toContain("Company 0");
    expect(context).not.toContain("Company 20");
  });

  it("explains when research hasn't run", () => {
    const none = { ...payload([]), research: null } as OpportunityPayload;
    const context = buildAssistantContext({ ...base, page: "opportunities", question: "Which prospects first?", payload: none });
    expect(context).toMatch(/research has NOT been run/i);
    expect(context).not.toContain("## Verified opportunities");
  });

  it("states locked items only as counts", () => {
    const locked = { ...payload([item("a1", "Acme")]), restricted: { opportunities: 7, painPoints: 2, gaps: 1, experiments: 0, competitorDetails: true } } as OpportunityPayload;
    const context = buildAssistantContext({ ...base, page: "opportunities", question: "?", payload: locked });
    expect(context).toContain("7 more opportunities");
    expect(context).toMatch(/never guess or describe them/);
  });
});
