import { describe, expect, it } from "vitest";
import type { Competitor, Opportunity } from "@/lib/intelligence/opportunities";
import type { RawAssessment } from "@/lib/server/opportunities/assess";
import { buildProductBrief } from "@/lib/server/opportunities/brief";
import { EVAL_NOW, EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { evidenceRefs, fallbackPricingUrl } from "@/lib/server/opportunities/market";
import { validatePlan } from "@/lib/server/opportunities/plan";
import { normaliseGithubRepos, searchWebSources } from "@/lib/server/opportunities/providers";
import { customerEvidenceGate, painEvidence, qualify, specificAction, teamPageLink, verifyTeamPeople, type QualifyContext } from "@/lib/server/opportunities/qualify";
import { isDiscussionPage, screenCandidate, type ScreenContext } from "@/lib/server/opportunities/screen";
import { resolveGoogleRedirect, sourceKey, type FoundSource } from "@/lib/server/opportunities/sources";
import { buildStrategy, trackQuotas } from "@/lib/server/opportunities/strategy";
import { triageRemoves } from "@/lib/server/opportunities/triage";

/**
 * Regression tests for where real candidates were lost in the production
 * runs for ratel.sh (0 prospects from 131 sources) and sendurl.to
 * (0 demand, 0 channels). URLs and titles are the real rejected candidates;
 * page bodies are SYNTHETIC.
 */

const LINKWELL = EVAL_WORLDS[0];
const MAILFORGE = EVAL_WORLDS[1];
const business = buildProductBrief({ domain: LINKWELL.domain, profile: LINKWELL.profile, customers: null, founder: null });
const businessStrategy = buildStrategy(LINKWELL.strategy, business).strategy;
const devBrief = buildProductBrief({ domain: MAILFORGE.domain, profile: MAILFORGE.profile, customers: null, founder: null });
const dev = buildStrategy(MAILFORGE.strategy, devBrief, true);
const shortbird: Competitor = { name: "Shortbird", domain: "shortbird.example", url: "https://shortbird.example/", kind: "direct", basis: "public", positioning: null, overlap: [], retrievedAt: null };
const screen = (strategy = businessStrategy, brief = business): ScreenContext => ({ brief, strategy, competitors: [shortbird], now: EVAL_NOW, recencyDays: 540 });
const daysAgo = (days: number) => new Date(EVAL_NOW - days * 86_400_000).toISOString();

function web(url: string, title: string, overrides: Partial<FoundSource> = {}): FoundSource {
  return {
    key: sourceKey(url), provider: "firecrawl_web", url, title, snippet: "", sourceType: "web_page", author: null, publishedAt: null, body: null, context: null,
    track: "demand", angle: "explicit_evaluation", query: "q", segment: null, hits: 1, meta: { pageDomain: new URL(url).hostname.replace(/^www\./, "") }, ...overrides,
  };
}

describe("screening keeps real discussions (lost in production as 'articles')", () => {
  it.each([
    ["https://community.openai.com/t/how-to-get-api-tool-call-to-choose-just-one-tool-accurately/123", "How to get API Tool Call to choose just one tool accurately"],
    ["https://community.n8n.io/t/how-to-debug-an-n8n-ai-agent-that-doesnt-call-its-tools/308788", "How to Debug an n8n AI Agent That Doesn't Call Its Tools"],
    ["https://community.hubspot.com/t/how-to-create-short-branded-redirect-urls-in-hubspot/1", "How to create short, branded redirect URLs in HubSpot?"],
    ["https://www.warriorforum.com/main-internet-marketing-discussion-forum/670554-what-best-link-tracker.html", "What is the best link tracker/shortener?"],
  ])("keeps %s", (url, title) => {
    expect(isDiscussionPage(url)).toBe(true);
    expect(screenCandidate(web(url, title), screen())).toBeNull();
  });

  it("still drops listicles and comparison articles", () => {
    expect(screenCandidate(web("https://laminar.sh/article/arize-phoenix-alternatives-2026", "Arize Phoenix Alternatives 2026: Top 10 for Agent ..."), screen())?.reason).toBe("generic_article");
    expect(screenCandidate(web("https://zapier.com/blog/best-url-shorteners", "The 7 best URL shorteners in 2027"), screen())?.reason).toBe("generic_article");
    expect(screenCandidate(web("https://example.com/blog/bitly-alternatives", "Bitly Alternatives in 2026: 6 URL Shorteners Compared"), screen())?.reason).toBe("generic_article");
  });

  it("is not fooled by blog paths that only look like threads", () => {
    expect(isDiscussionPage("https://medium.com/@someone/posts/123")).toBe(false);
    expect(isDiscussionPage("https://acme.com/blog/how-to-track-links")).toBe(false);
  });
});

describe("developer-tool customers: engineering teams' own posts count", () => {
  const customer = (url: string, title: string) => web(url, title, { track: "customers", angle: "segment_workflow", segment: "S1" });

  it("keeps a company's own engineering post for a developer tool", () => {
    expect(screenCandidate(customer("https://acme.io/engineering/how-we-built-our-support-agent", "How we built our support agent's tool routing"), screen(dev.strategy, devBrief))).toBeNull();
    expect(screenCandidate(customer("https://acme.io/blog/lessons-from-running-agents", "Lessons learned running agents in production"), screen(dev.strategy, devBrief))).toBeNull();
  });

  it("still rejects blog content for business software, and guides for any product", () => {
    expect(screenCandidate(customer("https://supermetrics.com/blog/marketing-attribution", "Marketing attribution in 2026"), screen())?.reason).toBe("generic_article");
    expect(screenCandidate(customer("https://acme.io/blog/how-to-build-agents", "How to build AI agents: a guide"), screen(dev.strategy, devBrief))?.reason).toBe("generic_article");
  });
});

describe("triage cannot remove what its track wants", () => {
  it("keeps channels on the distribution track (TLDR, AI Tinkerers were dropped in production)", () => {
    expect(triageRemoves("channel_not_customer", { track: "distribution", provider: "firecrawl_web" })).toBe(false);
    expect(triageRemoves("channel_not_customer", { track: "customers", provider: "firecrawl_web" })).toBe(true);
  });

  it("keeps Exa company results it can only judge by title", () => {
    expect(triageRemoves("unrelated", { track: "customers", provider: "exa" })).toBe(false);
    expect(triageRemoves("competitor_or_vendor", { track: "customers", provider: "exa" })).toBe(true);
    expect(triageRemoves("unrelated", { track: "demand", provider: "hackernews" })).toBe(true);
    expect(triageRemoves("fits_track", { track: "demand", provider: "hackernews" })).toBe(false);
    expect(triageRemoves(undefined, { track: "demand", provider: "hackernews" })).toBe(false);
  });
});

describe("budget follows what developer tools need", () => {
  const limits = { webSearches: 9, hnSearches: 8, githubSearches: 8, exaSearches: 3, repoChecks: 4 };

  it("gives named prospects the largest share and caps Hacker News keyword searches", () => {
    const quotas = trackQuotas("developer_infrastructure", dev.policy, limits);
    const total = (track: keyof typeof quotas) => Object.values(quotas[track]).reduce((sum, value) => sum + value, 0);
    expect(quotas.demand.hackernews).toBeLessThanOrEqual(4);
    expect(total("customers")).toBeGreaterThan(quotas.customers.firecrawl_web);
    expect(quotas.customers.github).toBe(2);
    expect(quotas.customers.firecrawl_web + quotas.customers.exa).toBeGreaterThanOrEqual(quotas.demand.firecrawl_web + quotas.demand.exa);
    // Paid searches never exceed the paid ceiling.
    const paid = (["customers", "demand", "distribution"] as const).reduce((sum, track) => sum + quotas[track].firecrawl_web + quotas[track].exa, 0);
    expect(paid).toBeLessThanOrEqual(limits.webSearches);
  });

  it("plans GitHub repository searches for developer-tool customers, short enough to match", () => {
    const quotas = trackQuotas("developer_infrastructure", dev.policy, limits);
    const plan = validatePlan(
      { queries: [
        { track: "customers", angle: "segment_workflow", provider: "github", segmentId: "S1", query: "password reset email notifications service", rationale: "Orgs sending email." },
        { track: "customers", angle: "segment_workflow", provider: "github", segmentId: "S1", query: "a very long query with far too many words for repository search to ever match", rationale: "Too long." },
      ] },
      { brief: devBrief, strategy: dev.strategy, policy: dev.policy, competitors: [], quotas },
    );
    expect(plan.filter((item) => item.provider === "github" && item.track === "customers").map((item) => item.query)).toEqual(["password reset email notifications service"]);
  });
});

describe("GitHub organisation repositories", () => {
  const repo = (overrides: Record<string, unknown>) => ({
    full_name: "acme/support-agent", name: "support-agent", description: "Customer support agent with 40 tools for refunds, orders and shipping",
    owner: { login: "acme", type: "Organization" }, fork: false, archived: false, is_template: false, stargazers_count: 120, pushed_at: daysAgo(3), homepage: "https://acme.io", topics: ["agents"],
    ...overrides,
  });

  it("keeps active organisation repositories, one per organisation, with the homepage they publish", () => {
    const items = normaliseGithubRepos({ items: [repo({}), repo({ full_name: "acme/other", name: "other" }), repo({ full_name: "jo/agent", owner: { login: "jo", type: "User" } }), repo({ full_name: "x/fork", owner: { login: "x", type: "Organization" }, fork: true }), repo({ full_name: "y/course", name: "agents-course", owner: { login: "y", type: "Organization" } })] });
    expect(items.map((item) => item.meta.repository)).toEqual(["acme/support-agent"]);
    expect(items[0]).toMatchObject({ sourceType: "repository", author: "acme", meta: { repo: { stars: 120, checked: true }, profiles: [{ kind: "website", url: "https://acme.io" }] } });
  });
});

describe("pain evidence that isn't a lead still counts as evidence", () => {
  const context: QualifyContext = { brief: business, strategy: businessStrategy, competitors: [shortbird], now: EVAL_NOW, recencyDays: 540, retrievedAt: new Date(EVAL_NOW).toISOString() };
  const BLANK = LINKWELL.assessments[Object.keys(LINKWELL.assessments)[0]];
  const raw = (overrides: Partial<RawAssessment>): RawAssessment => ({ ...BLANK, relation: "person_with_need", demandSignal: "technical_requirement", matchedCapabilityIds: ["K1"], solvesStatedProblem: "yes", resolved: "no", buildsInternally: "no", selfHostingRequired: "no", authorHandle: "", ...overrides, sourceId: "R1" } as RawAssessment);
  const body = "We manage campaign links for eight clients and our UTM tags are a mess every single month, nobody can find the right link.";

  it("keeps a verified first-hand problem from an old thread, not as demand", () => {
    const source = web("https://forum.example/t/utm-chaos/1", "UTM chaos", { body, sourceType: "forum_post", publishedAt: daysAgo(200) });
    const assessment = raw({ quote: "our UTM tags are a mess every single month" });
    const outcome = qualify(source, assessment, context);
    expect("rejected" in outcome && outcome.rejected.reason).toBeTruthy();
    const pain = painEvidence(source, assessment, outcome, context);
    expect(pain?.excerpt).toBe("our UTM tags are a mess every single month");
  });

  it("never turns unverified, solved or irrelevant reports into pain evidence", () => {
    const source = web("https://forum.example/t/utm-chaos/1", "UTM chaos", { body, sourceType: "forum_post", publishedAt: daysAgo(200) });
    const check = (overrides: Partial<RawAssessment>) => {
      const assessment = raw(overrides);
      return painEvidence(source, assessment, qualify(source, assessment, context), context);
    };
    expect(check({ quote: "our links are broken beyond repair" })).toBeNull();
    expect(check({ quote: "our UTM tags are a mess every single month", solvesStatedProblem: "no" })).toBeNull();
    expect(check({ quote: "our UTM tags are a mess every single month", relation: "generic_content" })).toBeNull();
  });

  it("feeds pain evidence to the synthesis after demand evidence, without duplicates", () => {
    const refs = evidenceRefs([] as Opportunity[], [
      { key: "a", url: "https://forum.example/t/1", title: "t", author: "ana", publishedAt: null, excerpt: "first" },
      { key: "b", url: "https://forum.example/t/1", title: "t", author: "ana", publishedAt: null, excerpt: "dupe" },
    ]);
    expect(refs.map((ref) => [ref.id, ref.opportunity, ref.excerpt.excerpt])).toEqual([["E1", null, "first"]]);
  });
});

describe("next actions are specific to the prospect", () => {
  const fallback = "Ask whether this workflow is a problem for them today.";

  it("keeps a short, specific step", () => {
    expect(specificAction("Ask how they track campaign clicks across client accounts", fallback)).toBe("Ask how they track campaign clicks across client accounts.");
  });

  it("falls back for generic, overclaiming or overlong steps", () => {
    expect(specificAction("Reach out", fallback)).toBe(fallback);
    expect(specificAction("They need a better link tool, so pitch them now.", fallback)).toBe(fallback);
    expect(specificAction("Email jane@acme.io about how they track campaign links today.", fallback)).toBe(fallback);
    expect(specificAction("Ask about their links. " + "Then also do many more things ".repeat(4), fallback)).toBe(fallback);
    expect(specificAction("Ask how they manage links; they would love to switch to us right away today, I think", fallback)).toBe(fallback);
  });
});

describe("competitor pricing", () => {
  it("tries the official pricing path on the competitor's own domain", () => {
    expect(fallbackPricingUrl("https://short.io/")).toBe("https://short.io/pricing");
    expect(fallbackPricingUrl("http://insecure.example/")).toBeNull();
  });
});

// Live Ratel benchmark 2026-12-13: a real Xero job read via the Athyna aggregator came back with athyna.com as Xero's website.
describe("employers named on third-party job boards", () => {
  const context: QualifyContext = { brief: business, strategy: businessStrategy, competitors: [shortbird], now: EVAL_NOW, recencyDays: 540, retrievedAt: new Date(EVAL_NOW).toISOString() };
  const BLANK = LINKWELL.assessments[Object.keys(LINKWELL.assessments)[0]];
  const body = "Northwind Agency is hiring. Every week we build campaign links by hand in a spreadsheet of UTM tags for twenty retail clients.";
  const raw = (organisationName: string) => ({ ...BLANK, relation: "customer_company", quote: "we build campaign links by hand in a spreadsheet of UTM tags", problem: "Builds campaign links by hand.", solvesStatedProblem: "yes", resolved: "no", buildsInternally: "no", selfHostingRequired: "no", matchedCapabilityIds: ["K3"], organisationName, hiringForWorkflow: "yes", sourceId: "R1" }) as RawAssessment;
  const listing = web("https://jobs.athyna.com/role/63817999", "Senior Engineer at Northwind Agency", { body, track: "customers", angle: "segment_workflow", sourceType: "web_page" });

  it("names the employer, links the listing, and never claims the board's site is theirs", () => {
    const outcome = qualify(listing, raw("Northwind Agency"), context);
    expect("opportunity" in outcome).toBe(true);
    if (!("opportunity" in outcome)) return;
    expect(outcome.opportunity.subject).toMatchObject({ name: "Northwind Agency", url: "https://jobs.athyna.com/role/63817999", identity: "named_on_listing" });
    expect(outcome.opportunity.prospect?.website).toBeNull();
    expect(outcome.opportunity.label).toBe("plausible_fit");
  });

  it("rejects a listing whose employer name isn't on the page", () => {
    const outcome = qualify(listing, raw("Some Other Co"), context);
    expect("rejected" in outcome && outcome.rejected.reason).toBe("unverified_identity");
  });
});

// Live SendURL benchmark: 10 results were google.com/goto links. Resolving one by hand returned
// 301 → www.google.com/goto → 302 → https://help.kit.com/en/articles/17360268-custom-link-tracking-domain.
describe("opaque Google redirects", () => {
  const GOTO = "https://google.com/goto?gsessionid=VZhB&url=CAESgQEBxCJF152rDx7vpxlO";
  const hop = (status: number, location?: string) => new Response(null, { status, headers: location ? { location } : {} });

  it("follows Google's own redirects to the destination without loading it", async () => {
    const calls: string[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(String(input));
      expect(init?.redirect).toBe("manual");
      return calls.length === 1 ? hop(301, GOTO.replace("https://google.com", "https://www.google.com")) : hop(302, "https://help.kit.com/en/articles/17360268-custom-link-tracking-domain?utm_source=x");
    }) as typeof fetch;
    expect(await resolveGoogleRedirect(GOTO, { fetch: fake })).toBe("https://help.kit.com/en/articles/17360268-custom-link-tracking-domain");
    expect(calls.every((url) => /google\.com\/goto/.test(url))).toBe(true);
  });

  it("gives up safely: non-Google start, non-http target, a loop, or a failure", async () => {
    const never = (async () => { throw new Error("must not fetch"); }) as unknown as typeof fetch;
    expect(await resolveGoogleRedirect("https://evil.example/goto?url=x", { fetch: never })).toBeNull();
    expect(await resolveGoogleRedirect(GOTO, { fetch: (async () => hop(302, "javascript:alert(1)")) as unknown as typeof fetch })).toBeNull();
    expect(await resolveGoogleRedirect(GOTO, { fetch: (async () => hop(302, GOTO)) as unknown as typeof fetch })).toBeNull();
    expect(await resolveGoogleRedirect(GOTO, { fetch: (async () => hop(200)) as unknown as typeof fetch })).toBeNull();
    expect(await resolveGoogleRedirect(GOTO, { fetch: (async () => { throw new Error("timeout"); }) as unknown as typeof fetch })).toBeNull();
  });

  it("turns a resolved redirect into a normal candidate, and keeps unresolved ones opaque", async () => {
    const searchWeb = (async () => [
      { url: GOTO, title: "Custom link tracking domain", description: "Set up a custom tracking domain" },
      { url: "https://google.com/goto?url=CAESunknown", title: "Unknown", description: "" },
    ]) as never;
    const sources = await searchWebSources(
      { query: "q", limit: 10, track: "demand", angle: "explicit_evaluation", segment: null, excludeDomains: [] } as never,
      { searchWeb, resolveRedirect: async (url) => (url === GOTO ? "https://help.kit.com/en/articles/17360268-custom-link-tracking-domain" : null) },
    );
    expect(sources.map((item) => [item.url, item.meta.opaque ?? false])).toEqual([
      ["https://help.kit.com/en/articles/17360268-custom-link-tracking-domain", false],
      ["https://google.com/goto?url=CAESunknown", true],
    ]);
  });
});

/**
 * The live benchmarks of 2026-12-13 (sendurl.to and ratel.sh). URLs and quotes
 * are the real ones the research returned; the classifications are what a
 * correct assessment says about each (or "unknown", to test the
 * deterministic checks that work without them).
 */
describe("benchmark prospects: generic, misclassified and recruiter evidence", () => {
  const context: QualifyContext = { brief: business, strategy: businessStrategy, competitors: [shortbird], now: EVAL_NOW, recencyDays: 540, retrievedAt: new Date(EVAL_NOW).toISOString() };
  const BLANK = LINKWELL.assessments[Object.keys(LINKWELL.assessments)[0]];
  const company = (url: string, name: string, quote: string, extra: Partial<RawAssessment> = {}, body = "") => {
    const source = web(url, name, { body: `${name}. ${body} ${quote}`, track: "customers", angle: "segment_workflow" });
    const raw = { ...BLANK, relation: "customer_company", quote, problem: "Runs campaigns for clients.", solvesStatedProblem: "partly", resolved: "no", buildsInternally: "no", selfHostingRequired: "no", fitLevel: "moderate", matchedCapabilityIds: ["K2"], fitBridge: "They run and report campaigns for many clients; K2 gives click analytics per campaign.", organisationName: name, sourceId: "R1", ...extra } as RawAssessment;
    return qualify(source, raw, context);
  };
  const reason = (outcome: ReturnType<typeof qualify>) => ("rejected" in outcome ? outcome.rejected.reason : "qualified");

  it.each([
    ["Digitz Era: a tagline, even unclassified", "https://digitzera.com/", "Digitz Era", "Social media & content agency · Karachi", {}],
    ["Homemade Social: a mission line", "https://homemadesocial.com/", "Homemade Social", "Our team combines our unique talents to blend data-driven strategies with the latest trends", { evidenceKind: "tagline_or_mission" }],
    ["McKee Media: who they are", "https://mckeemedia.net/welcome-to-mckee-media", "McKee Media", "We’re a boutique, full-service digital marketing agency based in the Austin, Texas area, helping growing businesses build their brands, connect with their audiences, and turn their marketing efforts into measurable results.", { evidenceKind: "company_description" }],
    ["Sociallyin: services, no workflow or scale", "https://sociallyin.com/", "Sociallyin", "We help Fortune 500 brands, as well as established mid-sized businesses with $10 million or more in annual revenue, build stronger connections and measurable business results through social.", { evidenceKind: "service_offering" }],
    ["Harvey: a mission statement", "https://harvey.ai/company/careers/fc038666", "Harvey", "By combining frontier agentic AI, an enterprise-grade platform, and deep domain expertise, we’re reshaping how critical knowledge work gets done for decades to come.", { evidenceKind: "tagline_or_mission" }],
    ["Noviz AI: a spliced menu fragment, even unclassified", "https://noviz.in/", "Noviz AI", "Noviz AI engine... Tool / Workflow Orchestration", {}],
  ] as const)("%s → generic evidence", (_case, url, name, quote, extra) => {
    expect(reason(company(url, name, quote, extra as Partial<RawAssessment>))).toBe("generic_evidence");
  });

  it.each([
    ["Homemade Social", "https://homemadesocial.com/", "Our team combines our unique talents to blend data-driven strategies with the latest trends"],
    ["McKee Media", "https://mckeemedia.net/welcome-to-mckee-media", "We’re a boutique, full-service digital marketing agency based in the Austin, Texas area, helping growing businesses build their brands."],
    ["Harvey", "https://harvey.ai/company/careers/fc038666", "By combining frontier agentic AI, an enterprise-grade platform, and deep domain expertise, we’re reshaping how critical knowledge work gets done."],
  ])("%s → generic even when the model leaves the evidence unclassified", (name, url, quote) => {
    expect(reason(company(url, name, quote))).toBe("generic_evidence");
  });

  it.each([
    // Ratel benchmark 2026-12-13: an HN commenter repeating something they read was offered as a prospect.
    ["passes on something read", "One thing I have read recently is that when you make a tool call it forces the model to go back to the agent, so the agent has to resend the whole prompt.", "insufficient_evidence"],
    ["apparently, second-hand", "Apparently most teams re-send the full context on every tool call, which is where the token bloat comes from.", "insufficient_evidence"],
    ["does the work themselves", "We run about forty agents in production and every tool call re-sends the whole prompt, so our token bill doubled.", null],
    ["read, then their own work", "I have read the docs twice, but our agent pipeline still re-sends the full prompt on every tool call.", null],
    ["no hearsay at all", "Each tool call in my coding agent forces another full request with the entire prompt attached.", null],
  ] as const)("an individual whose quote %s", (_case, quote, expected) => {
    const source = web("https://news.ycombinator.com/item?id=1", "Comment", { body: quote, track: "customers", angle: "segment_workflow" });
    const raw = { ...BLANK, relation: "individual_fit", quote, evidenceKind: "workflow_detail" } as RawAssessment;
    expect(customerEvidenceGate(source, raw, "moderate")?.reason ?? null).toBe(expected);
  });

  it("GoodSender is an email platform in the space: a possible partner, not a customer", () => {
    expect(reason(company("https://goodsender.com/", "GoodSender", "Your company blog and newsletter, built on the same engine that powers our email API.", { evidenceKind: "service_offering", orgType: "software_vendor_in_space" }))).toBe("partner_not_customer");
  });

  it("ProSearch: a recruiter's listing for an unnamed client is not a confirmed buyer", () => {
    const quote = "add tracing, logging, monitoring (Agent-Ops) to the agentic workflows our client runs in production";
    expect(reason(company("https://prosearchmaine.com/jobs/20624-senior-software-engineer-ai-agentic-full-stack", "ProSearch", quote, { evidenceKind: "job_requirement", orgType: "recruiter_or_staffing", jobPostedFor: "unnamed_client", hiringForWorkflow: "yes" }))).toBe("unverified_identity");
    // Caught from the page itself, even when the model misses it.
    expect(reason(company("https://prosearchmaine.com/jobs/20624", "ProSearch", quote, { evidenceKind: "job_requirement", hiringForWorkflow: "yes" }, "We are recruiting on behalf of our client, a fast-growing AI company."))).toBe("unverified_identity");
  });

  it("keeps specific evidence: stated client scale, an employer's own job requirement, a strong service fit", () => {
    expect(reason(company("https://socialhive.agency/", "Social Hive", "Strategy, content, Meta ads, branding and video production for 350+ brands.", { evidenceKind: "service_offering" }))).toBe("qualified");
    expect(reason(company("https://careers.americanexpress.com/en/sites/CX_1/job/26015075", "American Express", "Contribute to shared AI infrastructure, including LLM services, agent orchestration frameworks, and evaluation and monitoring tooling", { evidenceKind: "job_requirement", orgType: "end_user_business", jobPostedFor: "own_company", hiringForWorkflow: "yes" }))).toBe("qualified");
    expect(reason(company("https://intuitionmediagroup.com/", "Intuition Media Group", "From creative strategy through measurement & reporting, we build creator programs that earn credibility, not just impressions.", { evidenceKind: "service_offering", fitLevel: "strong" }))).toBe("qualified");
  });

  it("keeps fit and intent separate: a qualified company is labelled as a fit with no request", () => {
    const outcome = company("https://socialhive.agency/", "Social Hive", "Strategy, content, Meta ads, branding and video production for 350+ brands.", { evidenceKind: "service_offering" });
    expect("opportunity" in outcome && outcome.opportunity.prospect?.basis).toBe("inferred_fit");
    expect("opportunity" in outcome && outcome.opportunity.assessment?.intent.level).not.toMatch(/stated|explicit/);
  });
});

describe("team pages and named decision-makers", () => {
  it("finds the organisation's own team or about page, never another site's", () => {
    const links = ["https://cdn.example.net/team", "/about", "https://www.acme.example/company/leadership", "https://acme.example/blog/our-team-offsite"];
    expect(teamPageLink("https://acme.example/services", links, "acme.example")).toBe("https://www.acme.example/company/leadership");
    expect(teamPageLink("https://acme.example/services", ["/about-us"], "acme.example")).toBe("https://acme.example/about-us");
    expect(teamPageLink("https://acme.example/services", ["https://other.example/team"], "acme.example")).toBeNull();
  });

  it("keeps a person only when the page itself names them with a deciding role", () => {
    const page = { url: "https://acme.example/team", content: "Jane Doe, Co-founder and CEO. Sam Lee, Senior Designer. Ravi Patel — Head of Growth." };
    const people = verifyTeamPeople([
      { name: "Jane Doe", role: "Co-founder and CEO", quote: "Jane Doe, Co-founder and CEO" },
      { name: "Sam Lee", role: "Senior Designer", quote: "Sam Lee, Senior Designer" },
      { name: "Ravi Patel", role: "Head of Growth", quote: "Ravi Patel — Head of Growth" },
      { name: "Made Up", role: "CTO", quote: "Made Up, CTO" },
      { name: "Ravi Patel", role: "Head of Growth", quote: "Ravi Patel — Head of Growth" },
      { name: "growth team", role: "Head of Growth", quote: "growth team" },
    ], page);
    expect(people.map((person) => person.name)).toEqual(["Jane Doe", "Ravi Patel"]);
    expect(people[1].relevance).toMatch(/Head of Growth/);
  });
});

describe("demand phrased in the asker's words, not the product's labels", () => {
  // Live SendURL run: "What link shortener do you use?" (kboards.com) was rejected because the
  // capabilities are labels ("Custom domains", "UTM tracking") that share no word with the question.
  const labels = { ...business, capabilities: [{ id: "K1", text: "Custom domains", source: "website" as const }, { id: "K2", text: "Click analytics", source: "website" as const }, { id: "K3", text: "UTM tracking", source: "website" as const }] };
  const strategy = { ...businessStrategy, coreJob: "Shortens links on branded domains and tracks their clicks", workflows: ["manually creating UTM parameters and long, messy URLs for social posts"] };
  const context: QualifyContext = { brief: labels, strategy, competitors: [shortbird], now: EVAL_NOW, recencyDays: 540, retrievedAt: new Date(EVAL_NOW).toISOString() };
  const BLANK = LINKWELL.assessments[Object.keys(LINKWELL.assessments)[0]];
  const ask = (quote: string, extra: Partial<RawAssessment> = {}) => {
    const source = web("https://kboards.com/threads/what-link-shortener-do-you-use.258341", "What link shortener do you use? | Kindle Forum", { body: `Posted by inkwell_author. ${quote}`, track: "demand", angle: "explicit_evaluation", sourceType: "forum_post", publishedAt: new Date(EVAL_NOW - 20 * 86_400_000).toISOString() });
    return qualify(source, { ...BLANK, relation: "person_with_need", quote, intentQuote: quote, problem: "Looking for a link shortener for book promotion links.", solvesStatedProblem: "yes", resolved: "no", buildsInternally: "no", selfHostingRequired: "no", demandSignal: "explicit_evaluation", matchedCapabilityIds: ["K1", "K2"], authorHandle: "inkwell_author", personName: "inkwell_author", action: "reply_in_thread", actionSummary: "Answer which shortener fits their book promo links, then mention you built one.", sourceId: "R1", ...extra } as RawAssessment, context);
  };

  it("accepts a question about the product's core job", () => {
    const outcome = ask("What link shortener do you use? I want short links for my book promos that I can track.");
    expect("rejected" in outcome ? outcome.rejected : "qualified").toBe("qualified");
  });

  it("still rejects a need that only shares a vague word, or that the product doesn't solve", () => {
    expect(ask("What tool do you use to manage your book cover designs?", { matchedCapabilityIds: ["K1"], problem: "Looking for a tool to manage book cover designs." })).toMatchObject({ rejected: { reason: "workflow_without_fit" } });
    expect(ask("What link shortener do you use?", { solvesStatedProblem: "no", cannotSatisfy: "" })).toHaveProperty("rejected");
  });
});
