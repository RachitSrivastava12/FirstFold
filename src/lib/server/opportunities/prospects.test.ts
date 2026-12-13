import { describe, expect, it } from "vitest";
import type { ResearchStrategy } from "@/lib/intelligence/opportunities";
import type { RawAssessment } from "@/lib/server/opportunities/assess";
import { buildProductBrief } from "@/lib/server/opportunities/brief";
import { assess, EVAL_NOW, EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { classifyProfile, ownerKey, platformAuthor, profilesFromHnAbout, profilesFromPage } from "@/lib/server/opportunities/profiles";
import { qualify, verifiedPeople, type QualifyContext } from "@/lib/server/opportunities/qualify";
import { screenCandidate } from "@/lib/server/opportunities/screen";
import { sourceKey, type FoundSource } from "@/lib/server/opportunities/sources";

const [LINKWELL] = EVAL_WORLDS;
const brief = buildProductBrief({ domain: LINKWELL.domain, profile: LINKWELL.profile, customers: null, founder: null });
const prosumer: ResearchStrategy = { ...(LINKWELL.strategy as unknown as ResearchStrategy), archetype: "prosumer_tool", categoryTerms: ["link shortener"], segments: [{ id: "S1", name: "Indie marketers", workflow: "w", evidenceToLookFor: "e" }] } as ResearchStrategy;
const context: QualifyContext = { brief, strategy: prosumer, competitors: [], now: EVAL_NOW, recencyDays: 540, retrievedAt: new Date(EVAL_NOW).toISOString() };

function page(url: string, body: string, meta: FoundSource["meta"] = {}): FoundSource {
  return {
    key: sourceKey(url), provider: "firecrawl_web", url, title: "My campaign notes", snippet: "", sourceType: "web_page", author: null,
    publishedAt: new Date(EVAL_NOW - 20 * 86_400_000).toISOString(), body, context: null,
    track: "customers", angle: "segment_workflow", query: "my campaign link notes", segment: "S1", hits: 1,
    meta: { pageDomain: new URL(url).hostname.split(".").slice(-2).join("."), ...meta },
  };
}
const raw = (overrides: Partial<RawAssessment>): RawAssessment => ({ ...assess({}), sourceId: "R1", ...overrides }) as RawAssessment;

describe("profile links come only from pages the prospect controls", () => {
  it("classifies profiles and ignores share buttons, posts and search", () => {
    expect(classifyProfile("https://twitter.com/jane_doe")).toEqual({ kind: "x", url: "https://x.com/jane_doe" });
    expect(classifyProfile("https://x.com/jane_doe/status/123")).toBeNull();
    expect(classifyProfile("https://twitter.com/intent/tweet?text=hi")).toBeNull();
    expect(classifyProfile("https://www.linkedin.com/in/jane-doe/")).toEqual({ kind: "linkedin", url: "https://www.linkedin.com/in/jane-doe" });
    expect(classifyProfile("https://www.linkedin.com/shareArticle?url=x")).toBeNull();
    expect(classifyProfile("https://github.com/janedoe")).toEqual({ kind: "github", url: "https://github.com/janedoe" });
    expect(classifyProfile("https://github.com/janedoe/repo")).toBeNull();
    expect(classifyProfile("https://www.youtube.com/@janetrades")).toEqual({ kind: "youtube", url: "https://www.youtube.com/@janetrades" });
  });

  it("on a publishing platform, keeps only the author's own page, never the platform's footer links", () => {
    expect(platformAuthor("https://medium.com/@jane/my-trades-abc")).toEqual({ kind: "other", url: "https://medium.com/@jane" });
    expect(profilesFromPage("https://medium.com/@jane/my-trades-abc", ["https://twitter.com/Medium"])).toEqual([{ kind: "other", url: "https://medium.com/@jane" }]);
    expect(profilesFromPage("https://janetrades.com/journal", ["https://twitter.com/janetrades", "https://x.com/someoneelse", "/about"])).toEqual([{ kind: "x", url: "https://x.com/janetrades" }]);
  });

  it("treats two writers on one platform as two prospects", () => {
    expect(ownerKey("https://alice.substack.com/p/one")).not.toBe(ownerKey("https://bob.substack.com/p/two"));
    expect(ownerKey("https://agency.example/services")).toBe(ownerKey("https://www.agency.example/about"));
  });

  it("reads links a person wrote in their own Hacker News about", () => {
    const about = 'Trader. <a href="https:&#x2F;&#x2F;twitter.com&#x2F;jtrades">twitter</a> blog: https://jtrades.dev/notes';
    expect(profilesFromHnAbout(about)).toEqual([{ kind: "x", url: "https://x.com/jtrades" }, { kind: "website", url: "https://jtrades.dev/notes" }]);
  });
});

describe("named individuals (inferred fit)", () => {
  const body = "Jane Doe\n\nEvery week I tag my campaign links by hand and lose track of which UTM went where. I run three newsletters and track every click in a spreadsheet.";

  it("names the author from their own page and lists their own profiles, as inferred fit", () => {
    const source = page("https://janedoe.example/notes", body, { profiles: [{ kind: "x", url: "https://x.com/janedoe", via: "own_site" }] });
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "Every week I tag my campaign links by hand", problem: "Tags campaign links and UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), context);
    expect(outcome).not.toHaveProperty("rejected");
    if (!("opportunity" in outcome)) return;
    const item = outcome.opportunity;
    expect(item.subject).toMatchObject({ name: "Jane Doe", kind: "person" });
    expect(item.prospect).toMatchObject({ kind: "person", basis: "inferred_fit", website: "https://janedoe.example/" });
    expect(item.prospect?.profiles.map((profile) => profile.url)).toContain("https://x.com/janedoe");
    expect(item.demand).toBeNull();
    expect(item.action.kind).toBe("contact_person");
    expect(item.uncertainties.join(" ")).toMatch(/not demand/);
  });

  it("keeps an individual who already uses some tool: 'resolved' only ends a request for help", () => {
    const source = page("https://janedoe.example/notes", body);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "Every week I tag my campaign links by hand", problem: "Tags campaign links and UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"], resolved: "yes" }), context);
    expect(outcome).not.toHaveProperty("rejected");
  });

  it("refuses an author that says it is an automated agent", () => {
    const source = page("https://janedoe.example/notes", `${body}\n\nJane Doe is an autonomous agent that tags campaign links.`);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "Every week I tag my campaign links by hand", problem: "Tags campaign links and UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), context);
    expect(outcome).toMatchObject({ rejected: { reason: "unverified_identity" } });
  });

  it("treats someone who sells the product's job as a service as a competitor", () => {
    const auditing = { ...context, strategy: { ...context.strategy, workflows: ["Auditing landing pages for conversion friction"] } };
    const source = page("https://janedoe.example/notes", `${body}\n\nGrab one of my 5 FREE Audits for SaaS landing pages.`);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "Every week I tag my campaign links by hand", problem: "Tags campaign links and UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), auditing);
    expect(outcome).toMatchObject({ rejected: { reason: "direct_competitor" } });
  });

  it("refuses a quote stitched from interface fragments", () => {
    const source = page("https://janedoe.example/notes", `${body}\nNew message\non #help\nDraft reply\nSend reply`);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "New message on #help... Draft reply... Send reply", problem: "Tags UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), context);
    expect(outcome).toMatchObject({ rejected: { reason: "insufficient_evidence" } });
  });

  it("refuses a person the page doesn't name", () => {
    const source = page("https://janedoe.example/notes", body);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Somebody Else", quote: "Every week I tag my campaign links by hand", problem: "Tags UTM parameters by hand.", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), context);
    expect(outcome).toMatchObject({ rejected: { reason: "unverified_identity" } });
  });

  it("refuses an unverifiable quote", () => {
    const source = page("https://janedoe.example/notes", body);
    const outcome = qualify(source, raw({ relation: "individual_fit", personName: "Jane Doe", quote: "I would pay for a link tool today", solvesStatedProblem: "yes", matchedCapabilityIds: ["K3"] }), context);
    expect(outcome).toMatchObject({ rejected: { reason: "quote_not_found" } });
  });

  it("lets an individual's own blog post through screening for a prosumer product, but not a listicle", () => {
    const screen = { brief, strategy: prosumer, competitors: [], now: EVAL_NOW, recencyDays: 540 };
    expect(screenCandidate(page("https://jane.substack.com/p/my-week", ""), screen)).toBeNull();
    expect(screenCandidate({ ...page("https://jane.example/blog/best-tools", ""), title: "Top 10 link tools" }, screen)).toMatchObject({ reason: "generic_article" });
  });
});

describe("decision-makers named on an organisation's own page", () => {
  const source = page("https://agency.example/team", "Our team\n\nMaria Lopez, Head of Growth, runs client campaigns.\n\nWe help retailers run paid campaigns.");

  it("keeps people whose name and role are in a verified quote", () => {
    expect(verifiedPeople(raw({ people: [{ name: "Maria Lopez", role: "Head of Growth", quote: "Maria Lopez, Head of Growth, runs client campaigns." }] }), source)).toEqual([
      { name: "Maria Lopez", role: "Head of Growth", sourceUrl: "https://agency.example/team", quote: "Maria Lopez, Head of Growth, runs client campaigns." },
    ]);
  });

  it("drops invented people, roles and single names", () => {
    const people = verifiedPeople(raw({ people: [
      { name: "John Smith", role: "CEO", quote: "John Smith, CEO" },
      { name: "Maria", role: "Head of Growth", quote: "Maria Lopez, Head of Growth, runs client campaigns." },
      { name: "Maria Lopez", role: "CEO", quote: "Maria Lopez, Head of Growth, runs client campaigns." },
    ] }), source);
    expect(people).toEqual([{ name: "Maria Lopez", role: null, sourceUrl: "https://agency.example/team", quote: "Maria Lopez, Head of Growth, runs client campaigns." }]);
  });
});
