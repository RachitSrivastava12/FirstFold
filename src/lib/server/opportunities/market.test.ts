import { describe, expect, it } from "vitest";
import type { Competitor, Opportunity } from "@/lib/intelligence/opportunities";
import type { ProductBrief } from "@/lib/server/opportunities/brief";
import { evidenceRefs, pricingLink, verifyProfile, verifySynthesis, type CompetitorPages } from "@/lib/server/opportunities/market";
import { sourcePolicy, trackQuotas, buildStrategy } from "@/lib/server/opportunities/strategy";

const brief = {
  name: "Tradeline",
  domain: "tradeline.example",
  capabilities: [{ id: "K1", text: "Automated sniping of new token launches", source: "website" }, { id: "K2", text: "Paper trading", source: "website" }],
} as unknown as ProductBrief;

const competitor = { name: "Swiftbot", domain: "swiftbot.example", url: "https://swiftbot.example/", kind: "direct", basis: "public", positioning: "Fast trading bot", overlap: [], retrievedAt: null } as Competitor;
const pages: CompetitorPages = {
  competitor,
  pages: [
    { url: "https://swiftbot.example/", content: "Swiftbot is built for active Solana traders. Snipe new launches in one click. Copy trade top wallets." },
    { url: "https://swiftbot.example/fees", content: "Fees. We charge a 1% fee on every trade. No subscription." },
  ],
};

describe("competitor pages", () => {
  it("finds the pricing link the competitor publishes on its own domain", () => {
    expect(pricingLink("https://swiftbot.example/", ["https://other.example/pricing", "/docs", "https://swiftbot.example/pricing/enterprise", "https://swiftbot.example/pricing"])).toBe("https://swiftbot.example/pricing");
    expect(pricingLink("https://swiftbot.example/", ["https://swiftbot.example/blog"])).toBeNull();
  });

  it("keeps only claims quoted verbatim from the competitor's pages", () => {
    const profile = verifyProfile({
      id: "P1",
      audience: "built for active Solana traders",
      capabilities: [{ name: "Launch sniping", quote: "Snipe new launches in one click" }, { name: "AI signals", quote: "AI signals predict every pump" }],
      pricingModel: "transaction_fee",
      pricingSummary: "1% per trade",
      pricingQuote: "We charge a 1% fee on every trade",
      sharedCapabilityIds: ["K1", "K9"],
    }, pages, brief);
    expect(profile.audience?.text).toBe("built for active Solana traders");
    expect(profile.capabilities.map((item) => item.name)).toEqual(["Launch sniping"]);
    expect(profile.pricing).toMatchObject({ model: "transaction_fee", summary: "1% per trade", quote: { url: "https://swiftbot.example/fees" } });
    expect(profile.sharedCapabilities).toEqual(["Automated sniping of new token launches"]);
  });

  it("reports pricing as not published when the quote isn't on the page or states no price", () => {
    const invented = verifyProfile({ id: "P1", audience: "", capabilities: [], pricingModel: "subscription", pricingSummary: "$49/month", pricingQuote: "Pro plan $49/month", sharedCapabilityIds: ["K1"] }, pages, brief);
    expect(invented.pricing).toEqual({ model: "not_published", summary: null, quote: null });
    // No stated capabilities: overlap can't be claimed.
    expect(invented.sharedCapabilities).toEqual([]);
  });
});

const demand = (id: string, url: string, excerpt: string, author: string | null): Opportunity => ({
  id,
  track: "demand",
  subject: { name: `Thread ${id}`, kind: "person", url, identity: "handle" },
  summary: "Asks for a faster bot",
  evidence: [{ url, title: null, sourceType: "forum_post", provider: "exa", role: "need", author, publishedAt: "2026-10-01T00:00:00Z", retrievedAt: "2026-12-12T00:00:00Z", excerpt, verification: "verified", extractionMethod: "page_scrape", contentHash: "x" }],
}) as unknown as Opportunity;

describe("market synthesis verification", () => {
  const opportunities = [
    demand("o1", "https://forum-a.example/t/1", "my bot keeps missing launches by seconds", "alice"),
    demand("o2", "https://forum-b.example/t/9", "fills are too slow on new launches", "bob"),
    demand("o3", "https://forum-a.example/t/2", "fees eat all my profit", "carol"),
  ];
  const refs = evidenceRefs(opportunities);
  const input = { brief, audience: "Prosumer", opportunities, competitors: [competitor], substitutes: [] };

  it("separates repeated problems from single anecdotes, and drops uncited ones", () => {
    const market = verifySynthesis({
      painPoints: [
        { problem: "Bots miss new launches", evidenceIds: ["E1", "E2"], addressed: "direct", note: "K1 addresses it" },
        { problem: "Fees are too high", evidenceIds: ["E3"], addressed: "unclear", note: "" },
        { problem: "Invented problem", evidenceIds: ["E99"], addressed: "direct", note: "" },
      ],
      gaps: [],
      experiments: [],
    }, input, refs, []);
    expect(market.painPoints.map((item) => [item.problem, item.frequency, item.independentSources])).toEqual([
      ["Bots miss new launches", "repeated", 2],
      ["Fees are too high", "single", 1],
    ]);
    expect(market.painPoints[0].evidence[0]).toMatchObject({ url: "https://forum-a.example/t/1", opportunityId: "o1" });
  });

  it("downgrades claims that a competitor lacks something, and drops uncited experiments", () => {
    const market = verifySynthesis({
      painPoints: [],
      gaps: [
        { observation: "Swiftbot lacks paper trading, so cautious traders are underserved", basis: "evidence", refs: ["P1", "E1"] },
        { observation: "Traders worried about fees want transparent pricing", basis: "evidence", refs: ["E3"] },
        { observation: "Unsupported idea", basis: "evidence", refs: [] },
      ],
      experiments: [
        { title: "Offer paper trading to bot switchers", what: "x", why: "y", who: "z", how: "Reply in the cited threads", metric: "5 signups", refs: ["E1"] },
        { title: "Generic", what: "x", why: "y", who: "z", how: "Post on social media", metric: "", refs: [] },
      ],
    }, input, refs, []);
    expect(market.gaps.map((item) => item.basis)).toEqual(["hypothesis", "evidence", "hypothesis"]);
    expect(market.gaps[0].supports).toContain("Competitor: Swiftbot");
    expect(market.experiments.map((item) => item.title)).toEqual(["Offer paper trading to bot switchers"]);
  });
});

describe("buyer models", () => {
  it("looks for named individuals through their own pages for prosumer products, and uses Exa on every track", () => {
    const policy = sourcePolicy("prosumer_tool", false, true);
    expect(policy.firecrawl_web.tracks).toEqual(["customers", "demand", "distribution"]);
    expect(policy.exa.tracks).toEqual(["customers", "demand", "distribution"]);
    expect(policy.github.tracks).toEqual([]);
    const quotas = trackQuotas("prosumer_tool", policy, { webSearches: 8, hnSearches: 8, githubSearches: 5, exaSearches: 3, repoChecks: 3 });
    // Individuals are the main prospects for a prosumer tool.
    expect(quotas.customers.firecrawl_web + quotas.customers.exa).toBeGreaterThanOrEqual(3);
    // Exa replaces web searches one for one: the total never grows.
    const total = (Object.values(quotas) as Array<Record<string, number>>).reduce((sum, track) => sum + track.firecrawl_web + track.exa, 0);
    expect(total).toBe(8);
    expect(quotas.customers.exa + quotas.demand.exa + quotas.distribution.exa).toBe(3);
    expect(quotas.demand.firecrawl_web).toBeGreaterThanOrEqual(1);
  });

  it("keeps every source-policy reason within the stored strategy's limit", () => {
    for (const archetype of ["developer_infrastructure", "business_saas", "local_business", "consumer_app", "prosumer_tool", "marketplace"] as const) {
      for (const developer of [true, false]) for (const exa of [true, false]) {
        for (const item of Object.values(sourcePolicy(archetype, developer, exa))) expect(item.reason.length).toBeLessThanOrEqual(300);
      }
    }
  });

  it("uses Exa for business buyers' companies, discussions and partners", () => {
    expect(sourcePolicy("business_saas", true, true).exa.tracks).toEqual(["customers", "demand", "distribution"]);
    expect(sourcePolicy("business_saas", false, false).exa.tracks).toEqual([]);
  });

  it("lets the founder correct who pays", () => {
    const proposal = { archetype: "business_saas", developerAudience: false, businessModel: "", buyer: "trader", endUser: "trader", buyingProcess: "", maturity: "", workflows: [], acquisitionChannels: [], segments: [{ name: "Trading desks", workflow: "w", evidenceToLookFor: "e" }], categoryTerms: [], competitors: [], manualSubstitutes: [], coreJob: "", coreJobBasis: "inferred", adjacentCategories: [], unsuitable: [], adoptionRequirements: [] } as Parameters<typeof buildStrategy>[0];
    const prosumer = buildStrategy(proposal, { ...brief, customerType: "prosumers", developerFacing: false } as ProductBrief, true).strategy;
    expect(prosumer.archetype).toBe("prosumer_tool");
    // Segments are kept: for individuals they describe kinds of people to find.
    expect(prosumer.segments).toHaveLength(1);
    expect(prosumer.sources.find((source) => source.provider === "exa")?.tracks).toEqual(["customers", "demand", "distribution"]);
    expect(buildStrategy(proposal, { ...brief, customerType: "marketplace", developerFacing: false } as ProductBrief).strategy.archetype).toBe("marketplace");
  });
});

describe("readable synthesis", () => {
  it("replaces bracketed and bare ID lists without doubling brackets or names", () => {
    const opportunities = [demand("o1", "https://forum-a.example/t/1", "my bot keeps missing launches by seconds", "alice")];
    const refs = evidenceRefs(opportunities);
    const market = verifySynthesis({ painPoints: [], gaps: [{ observation: "Bots (like E1) and traders like E1 miss launches; K1 (Automated sniping of new token launches) helps (E9).", basis: "evidence", refs: ["E1"] }], experiments: [] }, { brief, audience: "", opportunities, competitors: [competitor], substitutes: [] }, refs, []);
    expect(market.gaps[0]?.observation).toBe("Bots (like Thread o1 (forum-a.example)) and traders like Thread o1 (forum-a.example) miss launches; Automated sniping of new token launches helps.");
  });

  it("never shows internal IDs to the founder", () => {
    const opportunities = [demand("o1", "https://forum-a.example/t/1", "my bot keeps missing launches by seconds", "alice")];
    const refs = evidenceRefs(opportunities);
    const market = verifySynthesis({ painPoints: [{ problem: "Missed launches (E1)", evidenceIds: ["E1"], addressed: "direct", note: "K1 handles this, unlike P1." }], gaps: [], experiments: [] }, { brief, audience: "", opportunities, competitors: [competitor], substitutes: [] }, refs, []);
    expect(market.painPoints[0].problem).toBe("Missed launches (Thread o1 (forum-a.example))");
    expect(market.painPoints[0].note).toBe("Automated sniping of new token launches handles this, unlike Swiftbot.");
  });
});
