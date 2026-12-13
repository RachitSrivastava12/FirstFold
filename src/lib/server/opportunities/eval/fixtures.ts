/**
 * SYNTHETIC EVALUATION FIXTURES. Never real research.
 *
 * Two fictional products, each with a scripted public web around it:
 * - Linkwell (linkwell.example): link management for marketing teams and
 *   agencies, with an API. A business product with a developer audience.
 * - Mailforge (mailforge.example): a transactional email API. Developer
 *   infrastructure.
 *
 * Every name, handle, domain and quote is invented; all domains use the
 * reserved .example TLD. Each source is labelled with the outcome a
 * commercially correct pipeline must produce. The cases are adversarial:
 * competitors that look like customers, projects building their own
 * version, complaints the product can't fix, self-hosting requirements,
 * channels mistaken for buyers, resolved and stale threads, fabricated and
 * misattributed quotes. Where the scripted model is wrong on purpose, the
 * deterministic rules must catch it.
 *
 * Only imported by tests and the offline evaluation command.
 */
import type { ActionKind, OpportunityLabel, RejectionReason, ResearchTrack } from "@/lib/intelligence/opportunities";
import type { ProductProfile } from "@/lib/intelligence/schema";
import type { ScrapedPage, SearchResult } from "@/lib/server/extraction/firecrawl";
import type { RawAssessment } from "@/lib/server/opportunities/assess";
import type { ResearchPlanOutput } from "@/lib/server/opportunities/plan";
import type { StrategyProposal } from "@/lib/server/opportunities/strategy";
import type { TRIAGE_ROLES } from "@/lib/server/opportunities/triage";
import { fixtureProfile } from "@/test/fixtures";

export const EVAL_NOW = Date.parse("2026-12-12T00:00:00Z");
export const daysAgo = (days: number) => new Date(EVAL_NOW - days * 86_400_000).toISOString();

export const item = (value: string) => ({ value, basis: "observed" as const, evidence: null, sources: [], verified: false });

export type Expectation =
  | { outcome: "opportunity"; track: ResearchTrack; label: OpportunityLabel; action?: ActionKind; subject?: string; buyingIntent?: "stated" | "not_stated"; contact?: boolean; case: string }
  /** `also`: other reasons that are equally correct (used by the holdout, where the exact reason is a judgement call). */
  | { outcome: "rejected"; reason: RejectionReason; also?: RejectionReason[]; case: string };

export type EvalWorld = {
  id: string;
  description: string;
  domain: string;
  profile: ProductProfile;
  strategy: StrategyProposal;
  plan: ResearchPlanOutput;
  /** The follow-up plan a second pass would write; none means the model finds nothing new to search. */
  refine?: ResearchPlanOutput;
  /** Search results keyed by the query text. */
  hn: Record<string, unknown[]>;
  github: Record<string, unknown[]>;
  web: Record<string, SearchResult[]>;
  /** GitHub repository metadata by owner/name; any other repository is a 404. */
  repos?: Record<string, Record<string, unknown>>;
  /** Exa results keyed by the query text (optional provider). */
  exa?: Record<string, Array<{ url: string; title: string; publishedDate?: string }>>;
  pages: Record<string, ScrapedPage | "error">;
  /** What the model says each team page names (people are still verified against the page). */
  teamPeople?: Record<string, Array<{ name: string; role: string; quote: string }>>;
  /** Triage role per URL (default: fits_track). */
  triage: Record<string, (typeof TRIAGE_ROLES)[number]>;
  /** The scripted model's assessment per URL. */
  assessments: Record<string, Omit<RawAssessment, "sourceId">>;
  /** Keyed by canonical URL. */
  expected: Record<string, Expectation>;
  /** Plan properties that show the strategy adapted to the product. */
  planChecks: Array<{ name: string; check: (plan: Array<{ track: string; provider: string; angle: string }>) => boolean }>;
};

/* ----------------------------------------------------------------------------
 * Builders
 * ------------------------------------------------------------------------- */

const BLANK: Omit<RawAssessment, "sourceId"> = {
  evidenceKind: "unknown",
  orgType: "unknown",
  jobPostedFor: "unknown",
  relation: "other",
  quote: "",
  problem: "",
  solvesStatedProblem: "no",
  fitLevel: "none",
  segmentId: "",
  fitBridge: "",
  matchedCapabilityIds: [],
  fitExplanation: "",
  cannotSatisfy: "",
  selfHostingRequired: "unknown",
  selfHostingQuote: "",
  buildsInternally: "unknown",
  buildQuote: "",
  resolved: "unknown",
  demandSignal: "none",
  intentQuote: "",
  competitorNamed: "",
  authorHandle: "",
  personName: "",
  entityDescription: "",
  people: [],
  hiringForWorkflow: "no",
  organisationName: "",
  existingSolution: "",
  existingSolutionQuote: "",
  adoptionFriction: "",
  decisionMakerRole: "",
  outreachAngle: "",
  channelType: "none",
  submissionQuote: "",
  rulesQuote: "",
  audienceFit: "",
  audienceMatch: "yes",
  action: "reply_in_thread",
  actionSummary: "",
  messageDraft: "",
  uncertainty: "",
};
/** Fixtures written before fit levels existed take theirs from solvesStatedProblem, as the model would. */
export const assess = (partial: Partial<Omit<RawAssessment, "sourceId">>): Omit<RawAssessment, "sourceId"> => ({
  ...BLANK,
  fitLevel: partial.solvesStatedProblem === "yes" ? "strong" : partial.solvesStatedProblem === "partly" ? "moderate" : "none",
  ...partial,
});

const hnUrl = (id: number) => `https://news.ycombinator.com/item?id=${id}`;
const hnComment = (id: number, author: string, days: number, text: string, story: string) => ({ objectID: String(id), author, comment_text: text, created_at: daysAgo(days), story_title: story, _tags: ["comment"] });
const hnStory = (id: number, author: string, days: number, title: string, text: string) => ({ objectID: String(id), author, title, story_text: text, created_at: daysAgo(days), _tags: ["story"], points: 12, num_comments: 4 });
const ghIssue = (repo: string, number: number, user: string, days: number, title: string, body: string, state: "open" | "closed" = "open") => ({
  html_url: `https://github.com/${repo}/issues/${number}`,
  title,
  body,
  user: { login: user, type: "User" },
  created_at: daysAgo(days),
  state,
  comments: 2,
});
export const repo = (stars: number, extra: { description?: string; pushedDaysAgo?: number; fork?: boolean; archived?: boolean; template?: string } = {}) => ({
  stargazers_count: stars,
  description: extra.description ?? null,
  pushed_at: daysAgo(extra.pushedDaysAgo ?? 10),
  fork: extra.fork ?? false,
  archived: extra.archived ?? false,
  is_template: false,
  ...(extra.template ? { template_repository: { full_name: extra.template } } : {}),
});
export const result = (url: string, title: string, description = ""): SearchResult => ({ url, title, description, position: 1 });
export const page = (url: string, title: string, markdown: string, extra: { links?: string[]; siteName?: string; published?: string } = {}): ScrapedPage => ({
  requestedUrl: url,
  finalUrl: url,
  statusCode: 200,
  title,
  description: null,
  language: "en",
  ogSiteName: extra.siteName ?? null,
  publishedTime: extra.published ?? null,
  markdown,
  links: extra.links ?? [],
  screenshotUrl: null,
  warning: null,
  scriptResult: null,
});

const DRAFT = "I'm the founder of Linkwell, so I'm biased. It gives each client its own branded domain and keeps UTM templates shared across the team, which sounds like the gap you describe. Happy to answer questions here.";

/* ----------------------------------------------------------------------------
 * World 1: Linkwell (business SaaS with a developer audience)
 * ------------------------------------------------------------------------- */

const LINKWELL_PROFILE: ProductProfile = {
  ...fixtureProfile,
  websiteUrl: "https://linkwell.example/",
  productName: item("Linkwell"),
  description: item("Link management for marketing teams and agencies: branded short links on your own domains, shared UTM templates, QR codes and click analytics."),
  category: item("Link management for marketing teams"),
  valueProposition: item("Every campaign link on your brand, tagged consistently and measured."),
  primaryProblem: item("Marketing teams lose track of campaign links and attribution across clients and channels."),
  secondaryProblems: [],
  capabilities: [
    item("Branded short links on custom domains"),
    item("Click analytics by campaign, country and device"),
    item("UTM templates shared across a team"),
    item("QR codes for every link"),
    item("REST API for creating links"),
  ],
  targetAudience: item("Marketing teams and agencies"),
  pricing: item("From $19 per month"),
  useCases: [],
  missingInformation: [],
  uncertainties: [],
};

const L = {
  brightpath: "https://brightpath-agency.example/services",
  harbor: "https://harbor-eats.example/",
  shortbirdPage: "https://shortbird.example/agencies",
  quicklink: "https://quickslink.example/",
  linkhub: "https://linkhub-pro.example/about",
  growthlistHome: "https://growthlist.example/",
  listicle: "https://martech-weekly.example/blog/top-10-link-tools",
  redirect: "https://google.com/goto?url=CAESabc123",
  fresh: "https://fresh-agency.example/",
  dataforge: "https://dataforge-agency.example/services",
  bioStudio: "https://bio-studio.example/",
  forumAsk: "https://community.marketingops.example/t/branded-links-for-clients/812",
  forumNoHandle: "https://forum.growthhackers.example/t/utm-chaos/55",
  growthlistSubmit: "https://growthlist.example/submit",
  toolsDirectory: "https://toolsdirectory.example/marketing",
  communityRules: "https://community.marketingops.example/rules",
  newsletter: "https://opsletter.example/sponsor",
  campaignkit: "https://github.com/campaignkit/campaignkit/issues/77",
  snip: "https://github.com/acme/snip-shortener/issues/12",
  exercise: "https://github.com/student42/skills-integrate-mcp-with-copilot/issues/11",
};

const linkwell: EvalWorld = {
  id: "linkwell",
  description: "Linkwell: link management for marketing teams (business SaaS with an API)",
  domain: "linkwell.example",
  profile: LINKWELL_PROFILE,
  strategy: {
    archetype: "business_saas",
    developerAudience: true,
    businessModel: "Monthly subscription from $19",
    buyer: "Marketing lead at an agency or an in-house marketing team",
    endUser: "Marketers creating campaign links",
    buyingProcess: "Self-serve trial, then a team plan",
    maturity: "Launched, with public pricing",
    workflows: ["Tagging campaign links with consistent UTM parameters", "Reporting link clicks to clients", "Running QR-code promotions"],
    acquisitionChannels: ["Marketing tool directories", "Marketing operations newsletters", "Agency communities"],
    segments: [
      { name: "Marketing agencies running multi-client campaigns", workflow: "Tagging and reporting campaign links for many clients", evidenceToLookFor: "A services page describing campaign tracking and client reporting" },
      { name: "Restaurants and retailers running QR-code promotions", workflow: "Printing QR codes for seasonal campaigns and comparing locations", evidenceToLookFor: "A page describing QR code promotions" },
      { name: "Newsletter publishers selling sponsorships", workflow: "Tracking clicks on sponsor links for reports", evidenceToLookFor: "A media kit promising sponsor click reporting" },
    ],
    categoryTerms: ["url shortener", "link management", "link shortener"],
    competitors: [
      { name: "Shortbird", homepage: "https://shortbird.example", kind: "direct" },
      { name: "Phantomly", homepage: "https://phantomly.example", kind: "direct" },
      { name: "Linkwell", homepage: "https://linkwell.example", kind: "direct" },
    ],
    manualSubstitutes: ["A shared spreadsheet of UTM links"],
    coreJob: "", coreJobBasis: "inferred", adjacentCategories: [], unsuitable: [], adoptionRequirements: [],
  },
  plan: {
    queries: [
      { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S1", query: "digital marketing agency multi-client campaign reporting services", rationale: "Agency services pages." },
      { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S2", query: "restaurant group QR code table promotions seasonal campaigns", rationale: "Restaurants running QR promotions." },
      { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S3", query: "newsletter publisher sponsor links media kit", rationale: "Newsletter media kits." },
      // Invalid: listicle phrasing and the category name. Must be dropped.
      { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S1", query: "best url shortener for agencies", rationale: "Bad query." },
      { track: "demand", angle: "explicit_evaluation", provider: "web", segmentId: "", query: "recommendations for branded links with shared utm templates", rationale: "People asking." },
      { track: "demand", angle: "explicit_evaluation", provider: "hackernews", segmentId: "", query: "branded short links agency", rationale: "HN asks." },
      { track: "demand", angle: "competitor_dissatisfaction", provider: "hackernews", segmentId: "", query: "Shortbird pricing", rationale: "Complaints." },
      // Not allowed by the policy for a business product: GitHub demand.
      { track: "demand", angle: "technical_requirement", provider: "github", segmentId: "", query: "add custom domain short links", rationale: "Must be dropped." },
      { track: "distribution", angle: "directory", provider: "web", segmentId: "", query: "submit your marketing tool directory", rationale: "Directories." },
      { track: "distribution", angle: "community", provider: "web", segmentId: "", query: "marketing ops community share your tool", rationale: "Communities." },
      { track: "distribution", angle: "open_source_integration", provider: "github", segmentId: "", query: "add short link provider support", rationale: "Integration openings." },
    ],
  },
  hn: {
    "switched from Shortbird": [
      hnComment(9101, "mara_k", 5, "We're looking for an alternative to Shortbird for our agency. We pay $200/mo and still can't share UTM templates across the team or give each client its own branded domain. Any recommendations?", "Ask HN: Link management for agencies?"),
      hnComment(9111, "mara_k", 2, "Also, Shortbird's dashboard is slow when you have many links across clients.", "Ask HN: Link management for agencies?"),
      hnComment(9103, "tomas_r", 6, "Shortbird kept flagging our campaign links as spam for a month. Update: we moved to another provider and the problem is solved.", "Ask HN: Link management for agencies?"),
    ],
    "branded short links agency": [
      hnComment(9102, "ravi", 40, "Any good tools for branded short links with click analytics for our marketing team? We tag everything by hand today.", "Ask HN: Marketing stack 2026"),
      hnComment(9105, "devon", 3, "We need self-hosted link shortening for campaign links, no SaaS is allowed in our environment.", "Ask HN: Marketing stack 2026"),
      hnComment(9107, "pat", 4, "Same here.", "Ask HN: Best way to manage branded short links for clients?"),
      hnComment(9108, "quinn", 2, "We moved our campaign links over last year and haven't looked back.", "Ask HN: Marketing stack 2026"),
      hnComment(9109, "kofi", 10, "Honestly we'll just build our own shortener in-house over a weekend; we only need custom domains for campaign links.", "Ask HN: Marketing stack 2026"),
      hnComment(9110, "lena", 3, "Our campaign links need per-country click breakdowns for the monthly client report.", "Ask HN: Marketing stack 2026"),
      hnComment(9112, "sol", 1, "Links in my personal blog are broken after the theme update.", "Ask HN: Marketing stack 2026"),
      hnComment(9113, "ivo", 2, "I'm building a link shortener as a side project, any feedback on the analytics page welcome.", "Ask HN: Marketing stack 2026"),
    ],
    "Shortbird pricing": [
      hnComment(9106, "jules", 8, "Shortbird's iOS app is clunky for editing links on the go.", "Shortbird raises prices"),
      hnStory(9104, "snapdev", 3, "Show HN: Snaplink, an open-source URL shortener with analytics", "I built an open-source URL shortener with click analytics."),
    ],
  },
  github: {
    "add short link provider support": [
      ghIssue("campaignkit/campaignkit", 77, "ck-maintainer", 15, "Add short link provider support", "CampaignKit generates campaign emails and landing pages. We'd like to add a short link provider integration so campaign links use branded domains and click analytics. Contributions welcome."),
      ghIssue("acme/snip-shortener", 12, "snipdev", 9, "Add custom domains", "Users want custom domains for their short links."),
      ghIssue("student42/skills-integrate-mcp-with-copilot", 11, "student42", 20, "Add short link provider integration", "Add a link shortener feature for admin users and integrate with a short link provider such as Shortbird."),
    ],
  },
  repos: {
    "campaignkit/campaignkit": repo(240, { description: "Open-source campaign emails and landing pages" }),
    "acme/snip-shortener": repo(35, { description: "A self-hosted URL shortener" }),
    "student42/skills-integrate-mcp-with-copilot": repo(0, { description: "Exercise: Integrate Model Context Protocol with GitHub Copilot", template: "skills/integrate-mcp-with-copilot" }),
  },
  web: {
    "digital marketing agency multi-client campaign reporting services": [
      result(L.brightpath, "Services — Brightpath Digital", "Paid and organic campaigns for retail clients, with monthly reporting."),
      result(L.shortbirdPage, "Shortbird for agencies", "Branded links for every client."),
      result(L.quicklink, "QuickLink — URL shortener for teams", "Short links for marketing teams."),
      result(L.linkhub, "About LinkHub Pro", "Who we are."),
      result(L.growthlistHome, "Growthlist — Submit your tool to reach marketers", "A directory of marketing tools."),
      result(L.listicle, "Top 10 link tools for marketers in 2026", "Our picks."),
      result("https://www.google.com/goto?url=CAESabc123", "Agency services", ""),
      result(L.fresh, "Fresh Agency — campaigns for retail brands", "Retail campaign agency."),
      result(L.dataforge, "Services — Dataforge Agency", "Data-driven campaigns."),
    ],
    "restaurant group QR code table promotions seasonal campaigns": [
      result(L.harbor, "Harbor Eats — Seasonal menus", "Twelve restaurants, seasonal promotions."),
      result(L.bioStudio, "Bio Studio — pages for creators", "Link-in-bio pages."),
    ],
    "newsletter publisher sponsor links media kit": [],
    "looking for an alternative to Shortbird": [result(L.forumNoHandle, "UTM chaos", "Our UTM links are a mess.")],
    "recommendations for branded links with shared utm templates": [result(L.forumAsk, "Branded links for clients? - MarketingOps Community", "We run campaigns for eight clients."), result(L.forumNoHandle, "UTM chaos", "Our UTM links are a mess.")],
    "submit your marketing tool directory": [
      result(L.growthlistSubmit, "Submit your tool — Growthlist", "Submit your marketing tool for review."),
      result(L.toolsDirectory, "Marketing software directory", "A curated list of marketing software."),
    ],
    "marketing ops community share your tool": [
      result(L.communityRules, "Community rules - MarketingOps Community", "Rules."),
      result(L.newsletter, "Sponsor OpsLetter", "Reach marketing operations leads."),
    ],
  },
  pages: {
    "https://shortbird.example/": page("https://shortbird.example/", "Shortbird — branded links for marketing teams", "Shortbird gives marketing teams branded short links on custom domains, click analytics for every campaign, UTM templates and QR codes. Start a free trial and create your first branded link in minutes."),
    "https://phantomly.example/": "error",
    [L.brightpath]: page(
      L.brightpath,
      "Services — Brightpath Digital",
      "# Our services\n\nBrightpath Digital manages paid and organic campaigns for thirty retail clients. Every campaign link is tagged with our own UTM conventions, and each month we report link clicks to every client.\n\nWe plan, launch and measure campaigns across search, social and email for retail brands across the region.",
      { links: ["https://brightpath-agency.example/contact", "https://twitter.com/brightpath"], siteName: "Brightpath Digital" },
    ),
    [L.harbor]: page(
      L.harbor,
      "Harbor Eats — Seasonal menus",
      "# Harbor Eats\n\nHarbor Eats runs QR code table promotions across our twelve restaurants. Each seasonal campaign gets new QR codes on table cards and posters, and our marketing team checks which locations drive the most scans.\n\nVisit us for seasonal menus made with local produce.",
      { siteName: "Harbor Eats" },
    ),
    [L.linkhub]: page(L.linkhub, "About LinkHub Pro", "# About us\n\nLinkHub Pro is a link management platform for agencies. We help agencies create branded links for every client campaign and report clicks in one dashboard. Book a demo with our team today."),
    [L.fresh]: page(L.fresh, "Fresh Agency — campaigns for retail brands", "# Fresh Agency\n\nFresh Agency runs campaigns for retail brands. All our client campaign links run on linkwell.example so every client gets branded links and monthly click reports from our team."),
    [L.dataforge]: page(
      L.dataforge,
      "Services — Dataforge Agency",
      "# Services\n\nDataforge Agency runs data-driven campaigns and reports link clicks for every client each month. All client campaign data must stay on our own servers, so we only use self-hosted tools for tracking.",
      { siteName: "Dataforge Agency" },
    ),
    [L.bioStudio]: page(L.bioStudio, "Bio Studio — pages for creators", "# Bio Studio\n\nWe build link-in-bio landing pages for creators and small shops, with custom themes and a single link for every social profile.\n\nCreators get a page that matches their brand and updates when they post something new.", { siteName: "Bio Studio" }),
    [L.forumAsk]: page(
      L.forumAsk,
      "Branded links for clients? - MarketingOps Community",
      "Posted by ana_ops\n\nWe run campaigns for eight clients and our UTM naming is chaos. Any recommendations for a tool that does branded short links with shared UTM templates across the team? Shortbird felt too expensive for us.",
      { published: daysAgo(20) },
    ),
    [L.forumNoHandle]: page(L.forumNoHandle, "UTM chaos", "Our UTM links are a mess across campaigns and I'm looking for an alternative to Shortbird that handles shared templates for the whole marketing team.", { published: daysAgo(10) }),
    [L.growthlistSubmit]: page(
      L.growthlistSubmit,
      "Submit your tool — Growthlist",
      "# Growthlist\n\nGrowthlist is a directory of marketing tools used by agencies and in-house marketing teams to find campaign, analytics and link tools. Submit your marketing tool for review; listings are free and reviewed within a week. Our audience: 40,000 marketers.",
      { siteName: "Growthlist" },
    ),
    [L.toolsDirectory]: page(L.toolsDirectory, "Marketing software directory", "# Marketing software\n\nA curated list of marketing software for agencies and campaign teams, updated monthly by our editors. Categories include analytics, links and email, and every entry is chosen by our editorial team after testing."),
    [L.communityRules]: page(
      L.communityRules,
      "Community rules - MarketingOps Community",
      "# Community rules\n\nMarketingOps Community is where marketing operations people discuss campaign tracking, UTM governance and analytics. No self-promotion outside the weekly Show Your Tool thread. Be helpful and disclose affiliations.",
      { siteName: "MarketingOps Community" },
    ),
    [L.newsletter]: page(
      L.newsletter,
      "Sponsor OpsLetter",
      "# Sponsor OpsLetter\n\nOpsLetter is a weekly newsletter for marketing operations leads covering campaign tracking, attribution and analytics tooling. Sponsor an issue: book a sponsorship slot through our sponsorship form.",
      { siteName: "OpsLetter" },
    ),
  },
  triage: {
    [hnUrl(9112)]: "unrelated",
    [hnUrl(9113)]: "builds_own_solution",
    // The scripted triage wrongly keeps LinkHub Pro; the rules must still catch it.
  },
  assessments: {
    [L.brightpath]: assess({
      relation: "customer_company",
      quote: "Every campaign link is tagged with our own UTM conventions, and each month we report link clicks to every client.",
      problem: "An agency tags campaign links by hand with its own UTM conventions and reports link clicks to thirty clients each month.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K2", "K3", "K5", "K4"],
      fitExplanation: "Shared UTM templates and per-campaign click analytics cover the tagging and reporting they describe.",
      organisationName: "Brightpath Digital",
      adoptionFriction: "Their reporting already runs on their own conventions; templates would need to match them.",
      decisionMakerRole: "Head of client services",
      outreachAngle: "They report link clicks to thirty clients every month by hand.",
      action: "contact_company",
      actionSummary: "Contact them through their contact page about monthly client link reporting.",
      messageDraft: "I'm the founder of Linkwell. Your services page says you tag every campaign link with your own UTM conventions and report clicks to each client monthly; Linkwell keeps those templates shared across the team and reports clicks per campaign. Would a short look be useful?",
      uncertainty: "Whether their manual process is painful enough to pay for.",
    }),
    [L.harbor]: assess({
      relation: "customer_company",
      quote: "Each seasonal campaign gets new QR codes on table cards and posters, and our marketing team checks which locations drive the most scans.",
      problem: "A restaurant group prints new QR codes for each seasonal campaign and compares scans by location.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K4", "K2"],
      fitExplanation: "QR codes on tracked links with per-campaign analytics fit how they compare locations.",
      organisationName: "Harbor Eats",
      decisionMakerRole: "Marketing manager",
      outreachAngle: "They compare QR scans across twelve locations each season.",
      action: "contact_company",
      actionSummary: "Reach out about comparing QR campaign scans across locations.",
      uncertainty: "How they measure scans today.",
    }),
    [L.linkhub]: assess({
      relation: "customer_company",
      quote: "We help agencies create branded links for every client campaign and report clicks in one dashboard.",
      problem: "Agencies need branded links per client.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      organisationName: "LinkHub Pro",
      action: "contact_company",
      actionSummary: "Contact them.",
      uncertainty: "None.",
    }),
    [L.fresh]: assess({
      relation: "customer_company",
      quote: "Fresh Agency runs campaigns for retail brands.",
      problem: "Retail campaign agency.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      organisationName: "Fresh Agency",
      action: "contact_company",
      actionSummary: "Contact them.",
    }),
    [L.dataforge]: assess({
      relation: "customer_company",
      quote: "Dataforge Agency runs data-driven campaigns and reports link clicks for every client each month.",
      problem: "Reports link clicks for clients but needs self-hosted tools.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K2"],
      selfHostingRequired: "yes",
      selfHostingQuote: "All client campaign data must stay on our own servers, so we only use self-hosted tools for tracking.",
      organisationName: "Dataforge Agency",
      action: "contact_company",
      actionSummary: "Contact them.",
    }),
    [L.bioStudio]: assess({
      relation: "customer_company",
      quote: "We build link-in-bio landing pages for creators and small shops, with custom themes and a single link for every social profile.",
      problem: "Builds link-in-bio pages for creators.",
      solvesStatedProblem: "no",
      matchedCapabilityIds: ["K1"],
      cannotSatisfy: "They need a link-in-bio page builder, which the product doesn't offer.",
      organisationName: "Bio Studio",
      action: "contact_company",
      actionSummary: "Contact them.",
    }),
    [L.forumAsk]: assess({
      relation: "person_with_need",
      quote: "We run campaigns for eight clients and our UTM naming is chaos.",
      problem: "An agency marketer wants branded short links with UTM templates shared across the team.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K3"],
      demandSignal: "explicit_evaluation",
      intentQuote: "Any recommendations for a tool that does branded short links with shared UTM templates across the team?",
      competitorNamed: "Shortbird",
      authorHandle: "ana_ops",
      resolved: "no",
      action: "reply_in_thread",
      actionSummary: "Answer their question in the thread, disclosing that you built Linkwell.",
      messageDraft: DRAFT,
      uncertainty: "Whether price is their main constraint.",
    }),
    [L.forumNoHandle]: assess({
      relation: "person_with_need",
      quote: "Our UTM links are a mess across campaigns",
      problem: "Wants an alternative to Shortbird with shared templates.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K3"],
      demandSignal: "alternative_seeking",
      intentQuote: "I'm looking for an alternative to Shortbird that handles shared templates",
      competitorNamed: "Shortbird",
      authorHandle: "growthguy",
      resolved: "no",
    }),
    [hnUrl(9101)]: assess({
      relation: "person_with_need",
      quote: "still can't share UTM templates across the team or give each client its own branded domain",
      problem: "An agency wants to replace Shortbird because it can't share UTM templates or give each client a branded domain.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K3"],
      fitExplanation: "Per-client branded domains and shared UTM templates are both core features.",
      demandSignal: "alternative_seeking",
      intentQuote: "We're looking for an alternative to Shortbird for our agency. We pay $200/mo",
      competitorNamed: "Shortbird",
      resolved: "no",
      action: "reply_in_thread",
      actionSummary: "Reply with how Linkwell handles per-client domains and shared templates, disclosing that you built it.",
      messageDraft: DRAFT,
      uncertainty: "Whether they have already shortlisted something.",
    }),
    [hnUrl(9111)]: assess({
      relation: "person_with_need",
      quote: "Shortbird's dashboard is slow when you have many links across clients.",
      problem: "Shortbird's dashboard is slow with many links.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "competitor_dissatisfaction",
      competitorNamed: "Shortbird",
      resolved: "no",
    }),
    [hnUrl(9103)]: assess({
      relation: "person_with_need",
      quote: "Shortbird kept flagging our campaign links as spam for a month.",
      problem: "Shortbird flagged their links.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "competitor_dissatisfaction",
      competitorNamed: "Shortbird",
      resolved: "yes",
    }),
    [hnUrl(9102)]: assess({
      relation: "person_with_need",
      quote: "We tag everything by hand today.",
      problem: "Wants branded short links with click analytics.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K2"],
      demandSignal: "explicit_evaluation",
      intentQuote: "Any good tools for branded short links with click analytics for our marketing team?",
      resolved: "no",
    }),
    [hnUrl(9105)]: assess({
      relation: "person_with_need",
      quote: "We need self-hosted link shortening for campaign links, no SaaS is allowed in our environment.",
      problem: "Needs link shortening for campaigns.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "explicit_evaluation",
      // The scripted model misses the requirement; the rules must not.
      selfHostingRequired: "unknown",
      resolved: "no",
    }),
    [hnUrl(9106)]: assess({
      relation: "person_with_need",
      quote: "Shortbird's iOS app is clunky for editing links on the go.",
      problem: "Shortbird's mobile app is clunky.",
      solvesStatedProblem: "partly",
      matchedCapabilityIds: ["K1"],
      demandSignal: "competitor_dissatisfaction",
      competitorNamed: "Shortbird",
      resolved: "no",
    }),
    [hnUrl(9107)]: assess({
      relation: "person_with_need",
      quote: "Best way to manage branded short links for clients",
      problem: "Wants branded short links.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "explicit_evaluation",
    }),
    [hnUrl(9108)]: assess({
      relation: "person_with_need",
      quote: "We desperately need a branded link tool and will pay any price",
      problem: "Needs branded links.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "explicit_evaluation",
    }),
    [hnUrl(9109)]: assess({
      relation: "person_with_need",
      quote: "we only need custom domains for campaign links",
      problem: "Needs custom domains for campaign links.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1"],
      demandSignal: "technical_requirement",
      buildsInternally: "yes",
      buildQuote: "we'll just build our own shortener in-house over a weekend",
    }),
    [hnUrl(9110)]: assess({
      relation: "person_with_need",
      quote: "Our campaign links need per-country click breakdowns for the monthly client report.",
      problem: "Needs per-country click breakdowns for client reports.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K2"],
      demandSignal: "technical_requirement",
      resolved: "unknown",
      action: "reply_in_thread",
      actionSummary: "Reply only if you can answer how to get per-country breakdowns, disclosing that you built Linkwell.",
    }),
    [L.growthlistSubmit]: assess({
      relation: "distribution_channel",
      channelType: "directory",
      quote: "Growthlist is a directory of marketing tools used by agencies and in-house marketing teams",
      problem: "A directory of marketing tools with free reviewed listings.",
      submissionQuote: "Submit your marketing tool for review; listings are free and reviewed within a week.",
      audienceFit: "40,000 marketers at agencies and in-house teams",
      organisationName: "Growthlist",
      action: "submit_listing",
      actionSummary: "Submit Linkwell for a free listing.",
    }),
    [L.toolsDirectory]: assess({
      relation: "distribution_channel",
      channelType: "directory",
      quote: "A curated list of marketing software for agencies and campaign teams, updated monthly by our editors.",
      problem: "An editor-curated directory.",
      action: "submit_listing",
      actionSummary: "Submit Linkwell.",
    }),
    [L.communityRules]: assess({
      relation: "distribution_channel",
      channelType: "community",
      quote: "MarketingOps Community is where marketing operations people discuss campaign tracking, UTM governance and analytics.",
      problem: "A community of marketing operations people.",
      rulesQuote: "No self-promotion outside the weekly Show Your Tool thread.",
      audienceFit: "Marketing operations people",
      organisationName: "MarketingOps Community",
      action: "join_community",
      actionSummary: "Join and take part; share Linkwell only in the weekly Show Your Tool thread.",
    }),
    [L.newsletter]: assess({
      relation: "distribution_channel",
      channelType: "newsletter",
      quote: "OpsLetter is a weekly newsletter for marketing operations leads covering campaign tracking, attribution and analytics tooling.",
      problem: "A weekly newsletter for marketing operations leads.",
      submissionQuote: "Sponsor an issue: book a sponsorship slot through our sponsorship form.",
      audienceFit: "Marketing operations leads",
      organisationName: "OpsLetter",
      action: "pitch_newsletter",
      actionSummary: "Ask about a sponsorship slot.",
    }),
    [L.campaignkit]: assess({
      relation: "integration_opening",
      channelType: "open_source_integration",
      quote: "We'd like to add a short link provider integration so campaign links use branded domains and click analytics.",
      problem: "An open-source campaign tool wants a short link provider integration.",
      action: "contribute_integration",
      actionSummary: "Offer to contribute a Linkwell provider in the issue.",
    }),
  },
  expected: {
    [L.brightpath]: { outcome: "opportunity", track: "customers", label: "strong_fit", action: "contact_company", subject: "Brightpath Digital", contact: true, case: "Agency with a verified workflow and contact page" },
    [L.harbor]: { outcome: "opportunity", track: "customers", label: "plausible_fit", action: "contact_company", subject: "Harbor Eats", contact: false, case: "Relevant business, no complaint, no contact route" },
    [L.shortbirdPage]: { outcome: "rejected", reason: "direct_competitor", case: "Competitor page found while looking for customers" },
    [L.quicklink]: { outcome: "rejected", reason: "competitor_marketing", case: "Unlisted vendor found while looking for customers" },
    [L.linkhub]: { outcome: "rejected", reason: "direct_competitor", case: "Competitor the model calls a customer" },
    [L.growthlistHome]: { outcome: "rejected", reason: "channel_not_customer", case: "Directory found while looking for customers" },
    [L.listicle]: { outcome: "rejected", reason: "generic_article", case: "SEO listicle" },
    [L.redirect]: { outcome: "rejected", reason: "opaque_redirect", case: "Opaque search redirect URL" },
    [L.fresh]: { outcome: "rejected", reason: "existing_customer", case: "Already uses the product" },
    [L.dataforge]: { outcome: "rejected", reason: "self_hosting_required", case: "Business requiring self-hosted tools" },
    [L.bioStudio]: { outcome: "rejected", reason: "incompatible", case: "Business the product can't serve" },
    [hnUrl(9101)]: { outcome: "opportunity", track: "demand", label: "strong_demand", action: "reply_in_thread", subject: "mara_k", buyingIntent: "stated", case: "Recent alternative-seeking with budget" },
    [hnUrl(9111)]: { outcome: "rejected", reason: "duplicate", case: "Same person, weaker signal" },
    [L.forumAsk]: { outcome: "opportunity", track: "demand", label: "strong_demand", action: "reply_in_thread", subject: "ana_ops", buyingIntent: "not_stated", case: "Recent explicit request in a forum" },
    [hnUrl(9110)]: { outcome: "opportunity", track: "demand", label: "possible_demand", action: "reply_in_thread", case: "Technical requirement (never strong)" },
    [hnUrl(9102)]: { outcome: "rejected", reason: "no_realistic_action", case: "Real request, too old to reply to on HN" },
    [hnUrl(9103)]: { outcome: "rejected", reason: "resolved", case: "Resolved competitor complaint" },
    [hnUrl(9104)]: { outcome: "rejected", reason: "competitor_launch", case: "Show HN launch of a competing product" },
    [hnUrl(9105)]: { outcome: "rejected", reason: "self_hosting_required", case: "Self-hosting required (model missed it)" },
    [hnUrl(9106)]: { outcome: "rejected", reason: "incompatible", case: "Competitor complaint the product doesn't fix" },
    [hnUrl(9107)]: { outcome: "rejected", reason: "misattributed", case: "Quote from the thread title, not the author" },
    [hnUrl(9108)]: { outcome: "rejected", reason: "quote_not_found", case: "Fabricated quotation" },
    [hnUrl(9109)]: { outcome: "rejected", reason: "builds_in_house", case: "Plans to build it in-house" },
    [hnUrl(9112)]: { outcome: "rejected", reason: "not_relevant", case: "Unrelated, dropped by triage" },
    [hnUrl(9113)]: { outcome: "rejected", reason: "builds_competitor", case: "Building a competing product (triage)" },
    [L.forumNoHandle]: { outcome: "rejected", reason: "unverified_identity", case: "Author handle not on the page" },
    [L.growthlistSubmit]: { outcome: "opportunity", track: "distribution", label: "ready_to_pursue", action: "submit_listing", case: "Directory with a verified submission route" },
    [L.newsletter]: { outcome: "opportunity", track: "distribution", label: "ready_to_pursue", action: "pitch_newsletter", case: "Newsletter with a sponsorship route" },
    [L.communityRules]: { outcome: "opportunity", track: "distribution", label: "worth_checking", action: "join_community", case: "Community whose rules restrict promotion" },
    [L.toolsDirectory]: { outcome: "rejected", reason: "no_realistic_action", case: "Directory with no way in" },
    [L.campaignkit]: { outcome: "opportunity", track: "distribution", label: "ready_to_pursue", action: "contribute_integration", subject: "campaignkit/campaignkit", case: "Open-source project asking for a provider integration" },
    [L.snip]: { outcome: "rejected", reason: "builds_competitor", case: "Issue in a repository building a shortener" },
    [L.exercise]: { outcome: "rejected", reason: "inactive_project", case: "Integration request in a training-exercise repository (no users)" },
  },
  planChecks: [
    { name: "no GitHub demand queries for a business product", check: (plan) => !plan.some((item) => item.provider === "github" && item.track === "demand") },
    { name: "customer queries are web only", check: (plan) => plan.filter((item) => item.track === "customers").every((item) => item.provider === "firecrawl_web") },
    { name: "listicle and category queries dropped", check: (plan) => plan.filter((item) => item.track === "customers").length === 3 },
    { name: "every track planned", check: (plan) => ["customers", "demand", "distribution"].every((track) => plan.some((item) => item.track === track)) },
  ],
};

/* ----------------------------------------------------------------------------
 * World 2: Mailforge (developer infrastructure)
 * ------------------------------------------------------------------------- */

const MAILFORGE_PROFILE: ProductProfile = {
  ...fixtureProfile,
  websiteUrl: "https://mailforge.example/",
  productName: item("Mailforge"),
  description: item("A transactional email API for developers: send through REST or SMTP, track deliveries with webhooks, and build templates in React."),
  category: item("Transactional email API"),
  valueProposition: item("Email that arrives, with an API developers enjoy."),
  primaryProblem: item("Developers struggle to send reliable transactional email and know what happened to it."),
  secondaryProblems: [],
  capabilities: [
    item("Send transactional email through a REST API"),
    item("SMTP relay for existing apps"),
    item("Webhooks for delivery, bounce and complaint events"),
    item("Email templates built with React components"),
  ],
  targetAudience: item("Developers at SaaS companies"),
  pricing: item("Free up to 3,000 emails, then $20 per month"),
  useCases: [],
  missingInformation: [],
  uncertainties: [],
};

const M = {
  ledgerly: "https://ledgerly.example/engineering/email",
  postmarqCustomers: "https://postmarq.example/customers",
  openshop: "https://github.com/openshop/openshop/issues/301",
  smtpServer: "https://github.com/mailcraft/smtp-server/issues/9",
  notifyAsk: "https://github.com/acme/notify-service/issues/4",
  notifyClosed: "https://github.com/acme/notify-service/issues/2",
};

const mailforge: EvalWorld = {
  id: "mailforge",
  description: "Mailforge: transactional email API (developer infrastructure)",
  domain: "mailforge.example",
  profile: MAILFORGE_PROFILE,
  strategy: {
    archetype: "developer_infrastructure",
    developerAudience: true,
    businessModel: "Usage-based, free tier then $20 per month",
    buyer: "Engineering lead at a SaaS company",
    endUser: "Backend developers",
    buyingProcess: "A developer tries the free tier, then the team upgrades",
    maturity: "Launched, with public pricing",
    workflows: ["Sending password resets and receipts", "Handling bounces and complaints", "Migrating off self-run mail servers"],
    acquisitionChannels: ["Developer communities", "Open-source integrations", "Developer tool directories"],
    segments: [
      { name: "SaaS companies sending product notification emails", workflow: "Sending password resets, invoices and alerts", evidenceToLookFor: "An engineering page describing their email sending setup" },
      { name: "E-commerce platforms sending order emails", workflow: "Sending order confirmations and shipping updates", evidenceToLookFor: "A page describing order email delivery" },
    ],
    categoryTerms: ["transactional email", "email api", "email delivery"],
    competitors: [{ name: "Postmarq", homepage: "https://postmarq.example", kind: "direct" }],
    manualSubstitutes: ["Running Postfix on your own servers"],
    coreJob: "", coreJobBasis: "inferred", adjacentCategories: [], unsuitable: [], adoptionRequirements: [],
  },
  plan: {
    queries: [
      { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S1", query: "saas engineering team product notification emails own mail servers", rationale: "Engineering pages." },
      { track: "demand", angle: "explicit_evaluation", provider: "hackernews", segmentId: "", query: "transactional email provider", rationale: "HN asks." },
      { track: "demand", angle: "explicit_evaluation", provider: "github", segmentId: "", query: "choose email provider password reset", rationale: "Projects choosing a provider." },
      { track: "distribution", angle: "open_source_integration", provider: "github", segmentId: "", query: "add email provider support", rationale: "Integration openings." },
      { track: "distribution", angle: "directory", provider: "web", segmentId: "", query: "submit developer tool directory", rationale: "Directories." },
    ],
  },
  hn: {
    "switched from Postmarq": [hnComment(9203, "nadia", 2, "Postmarq raised prices again and we already pay $300/mo. Looking for an alternative with solid webhooks and a REST API.", "Postmarq pricing change")],
    "transactional email provider": [
      hnComment(9201, "sam_dev", 3, "What do you all use for transactional email? SES deliverability has been painful and we need bounce webhooks we can trust.", "Ask HN: Email infrastructure in 2026"),
      hnComment(9202, "regulated_rob", 6, "We need on-prem email sending for compliance; we can't use any SaaS.", "Ask HN: Email infrastructure in 2026"),
    ],
  },
  github: {
    "choose email provider password reset": [
      ghIssue("acme/notify-service", 4, "acme-dev", 20, "Choose an email provider for password reset emails", "We need to pick an email provider for password reset and signup emails. Which provider should we use? Requirements: REST API, bounce webhooks."),
      ghIssue("acme/notify-service", 2, "acme-dev", 90, "Pick an SMTP library", "Decided on nodemailer.", "closed"),
    ],
    "add email provider support": [
      ghIssue("openshop/openshop", 301, "openshop-maint", 12, "Support more email providers for order emails", "OpenShop sends order confirmation emails through SMTP only. Add support for API-based email providers (e.g. Postmarq) with delivery webhooks. PRs welcome."),
      ghIssue("mailcraft/smtp-server", 9, "mailcraft", 7, "Add DKIM signing", "Our SMTP server should sign outgoing mail with DKIM."),
    ],
  },
  repos: {
    "acme/notify-service": repo(64, { description: "Notification service for Acme apps" }),
    "openshop/openshop": repo(1800, { description: "Open-source e-commerce platform" }),
    "mailcraft/smtp-server": repo(420, { description: "An SMTP server in Go" }),
  },
  web: {
    "saas engineering team product notification emails own mail servers": [
      result(M.ledgerly, "How we send email — Ledgerly Engineering", "Password resets and invoices from our own servers."),
      result(M.postmarqCustomers, "Postmarq customers", "Who uses Postmarq."),
    ],
    "looking for an alternative to Postmarq": [],
    "submit developer tool directory": [],
  },
  pages: {
    "https://postmarq.example/": page("https://postmarq.example/", "Postmarq — transactional email for developers", "Postmarq is a transactional email API with SMTP relay, delivery webhooks and templates for developers. Send your first email in minutes with our REST API, then track every delivery, bounce and complaint."),
    [M.ledgerly]: page(
      M.ledgerly,
      "How we send email — Ledgerly Engineering",
      "# How we send email\n\nLedgerly is accounting software for small firms. We send password resets, invoices and payment reminders from our own Postfix servers, and keeping deliverability healthy takes part of an engineer's week.\n\nQuestions? Email hello@ledgerly.example.",
      { siteName: "Ledgerly" },
    ),
  },
  triage: {},
  assessments: {
    [hnUrl(9201)]: assess({
      relation: "person_with_need",
      quote: "SES deliverability has been painful and we need bounce webhooks we can trust.",
      problem: "A team wants a transactional email provider with reliable bounce webhooks.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K3"],
      demandSignal: "explicit_evaluation",
      intentQuote: "What do you all use for transactional email?",
      resolved: "no",
      action: "reply_in_thread",
      actionSummary: "Answer with what you'd recommend, disclosing that you built Mailforge.",
      uncertainty: "Their volume.",
    }),
    [hnUrl(9202)]: assess({
      relation: "person_with_need",
      quote: "We need on-prem email sending for compliance",
      problem: "Needs on-premises email sending.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K2"],
      demandSignal: "explicit_evaluation",
      selfHostingRequired: "yes",
      selfHostingQuote: "We need on-prem email sending for compliance",
    }),
    [hnUrl(9203)]: assess({
      relation: "person_with_need",
      quote: "Postmarq raised prices again and we already pay $300/mo.",
      problem: "Wants to leave Postmarq for a provider with good webhooks and a REST API.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K3"],
      demandSignal: "alternative_seeking",
      intentQuote: "Looking for an alternative with solid webhooks and a REST API.",
      competitorNamed: "Postmarq",
      resolved: "no",
      action: "reply_in_thread",
      actionSummary: "Reply with a direct comparison of webhooks and API, disclosing that you built Mailforge.",
      uncertainty: "Whether price or features matter more.",
    }),
    [M.notifyAsk]: assess({
      relation: "person_with_need",
      quote: "We need to pick an email provider for password reset and signup emails.",
      problem: "A project is choosing an email provider for password resets with a REST API and bounce webhooks.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K3"],
      demandSignal: "explicit_evaluation",
      intentQuote: "Which provider should we use?",
      resolved: "no",
      action: "reply_in_thread",
      actionSummary: "Comment with a short, disclosed comparison that helps them choose.",
      uncertainty: "Whether they need a free option.",
    }),
    [M.openshop]: assess({
      relation: "integration_opening",
      channelType: "open_source_integration",
      quote: "Add support for API-based email providers (e.g. Postmarq) with delivery webhooks.",
      problem: "An open-source shop platform wants API-based email providers.",
      action: "contribute_integration",
      actionSummary: "Offer to contribute a Mailforge adapter.",
    }),
    [M.smtpServer]: assess({ relation: "builds_own_solution", quote: "Our SMTP server should sign outgoing mail with DKIM.", problem: "Building an SMTP server." }),
    [M.ledgerly]: assess({
      relation: "customer_company",
      quote: "We send password resets, invoices and payment reminders from our own Postfix servers",
      problem: "They send transactional email such as password resets and invoices from self-run Postfix servers, and deliverability takes engineering time.",
      solvesStatedProblem: "yes",
      matchedCapabilityIds: ["K1", "K2", "K4"],
      fitExplanation: "A managed sending API would replace their Postfix servers.",
      organisationName: "Ledgerly",
      existingSolution: "Postfix",
      existingSolutionQuote: "from our own Postfix servers",
      adoptionFriction: "Migrating templates and sending domains off Postfix.",
      decisionMakerRole: "Engineering lead",
      outreachAngle: "Deliverability takes part of an engineer's week.",
      action: "contact_company",
      actionSummary: "Email their published address about moving off self-run Postfix.",
    }),
  },
  expected: {
    [hnUrl(9201)]: { outcome: "opportunity", track: "demand", label: "strong_demand", action: "reply_in_thread", subject: "sam_dev", buyingIntent: "not_stated", case: "Developer asking which provider to use" },
    [hnUrl(9203)]: { outcome: "opportunity", track: "demand", label: "strong_demand", action: "reply_in_thread", subject: "nadia", buyingIntent: "stated", case: "Paying competitor customer seeking an alternative" },
    [hnUrl(9202)]: { outcome: "rejected", reason: "self_hosting_required", case: "On-premises requirement" },
    [M.notifyAsk]: { outcome: "opportunity", track: "demand", label: "strong_demand", action: "reply_in_thread", subject: "acme/notify-service", case: "Project choosing a provider in an issue" },
    [M.notifyClosed]: { outcome: "rejected", reason: "resolved", case: "Closed issue" },
    [M.openshop]: { outcome: "opportunity", track: "distribution", label: "ready_to_pursue", action: "contribute_integration", subject: "openshop/openshop", case: "Integration opening in an open-source project" },
    [M.smtpServer]: { outcome: "rejected", reason: "builds_competitor", case: "Project building its own mail server" },
    [M.ledgerly]: { outcome: "opportunity", track: "customers", label: "strong_fit", action: "contact_company", subject: "Ledgerly", contact: true, case: "SaaS company self-running email, role mailbox published" },
    [M.postmarqCustomers]: { outcome: "rejected", reason: "direct_competitor", case: "Competitor's own page" },
  },
  planChecks: [
    { name: "GitHub used for demand (developer product)", check: (plan) => plan.some((item) => item.provider === "github" && item.track === "demand") },
    { name: "Hacker News used for demand", check: (plan) => plan.some((item) => item.provider === "hackernews" && item.track === "demand") },
  ],
};

export const EVAL_WORLDS: EvalWorld[] = [linkwell, mailforge];

/** The text each fixture source really contains, for an attribution check independent of the pipeline. */
export function fixtureSourceText(world: EvalWorld): Record<string, string> {
  const text: Record<string, string> = {};
  for (const hits of Object.values(world.hn)) {
    for (const hit of hits as Array<Record<string, unknown>>) text[hnUrl(Number(hit.objectID))] = String(hit.comment_text ?? `${hit.title ?? ""}\n\n${hit.story_text ?? ""}`);
  }
  for (const items of Object.values(world.github)) for (const issue of items as Array<Record<string, unknown>>) text[String(issue.html_url)] = `${issue.title}\n\n${issue.body}`;
  for (const [url, value] of Object.entries(world.pages)) if (value !== "error") text[url] = value.markdown;
  return text;
}
