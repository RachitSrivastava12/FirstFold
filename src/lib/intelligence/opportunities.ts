import { z } from "zod";

/**
 * Opportunity research: who could realistically become a customer, who is
 * asking for this right now, and where the founder can reach them.
 *
 * Research runs in three independent tracks:
 * - customers: real businesses whose own public pages show a workflow the
 *   product improves. A workflow is not buying intent, and is never shown
 *   as one.
 * - demand: public requests, alternative-seeking and unresolved complaints,
 *   in the author's own words.
 * - distribution: directories, newsletters, communities, marketplaces and
 *   integration ecosystems with a verifiable way in.
 *
 * Three things are kept strictly apart:
 * - evidence: what a public source says, verbatim, with where and when;
 * - interpretation: how we classify it (track, relationship, label);
 * - outcomes: what the founder later records (tracker, not this document).
 *
 * A verified quote proves the source contains the statement, not that our
 * reading of it is right; every opportunity carries its uncertainties.
 *
 * Bump OPPORTUNITY_SCHEMA_VERSION when the shape changes. Version 1 results
 * (single-track) are not migrated: the view asks for a re-run.
 */
export const OPPORTUNITY_SCHEMA_VERSION = 2;

/* ----------------------------------------------------------------------------
 * Vocabularies
 * ------------------------------------------------------------------------- */

export const RESEARCH_TRACKS = ["customers", "demand", "distribution"] as const;
export type ResearchTrack = (typeof RESEARCH_TRACKS)[number];

export const TRACK_LABELS: Record<ResearchTrack, string> = {
  customers: "Named prospects",
  demand: "Active demand",
  distribution: "Distribution",
};

/** What kind of product this is decides where its buyers can be found. */
export const PRODUCT_ARCHETYPES = ["developer_infrastructure", "business_saas", "local_business", "consumer_app", "prosumer_tool", "marketplace"] as const;
export type ProductArchetype = (typeof PRODUCT_ARCHETYPES)[number];

/** How the founder reads each product type: who pays. */
export const BUYER_MODEL_LABELS: Record<ProductArchetype, string> = {
  developer_infrastructure: "Developer tool",
  business_saas: "B2B",
  local_business: "B2B (local businesses)",
  consumer_app: "B2C",
  prosumer_tool: "Prosumer",
  marketplace: "Marketplace",
};

/** The buyer model of a stored strategy. Developer reach is part of its deterministic source policy. */
export function strategyBuyerModel(strategy: { archetype: ProductArchetype; sources: Array<{ provider: string; tracks: string[] }> }, developerAudience?: boolean): string {
  const developers = developerAudience ?? strategy.sources.some((source) => (source.provider === "github" || source.provider === "hackernews") && source.tracks.length > 0);
  return buyerModelLabel(strategy.archetype, strategy.archetype === "developer_infrastructure" ? false : developers);
}

/** Plain-language buyer model, including mixed audiences. */
export function buyerModelLabel(archetype: ProductArchetype, developerAudience = false): string {
  const base = BUYER_MODEL_LABELS[archetype];
  return developerAudience && archetype !== "developer_infrastructure" ? `Mixed: ${base} and developers` : base;
}

/** Demand signals, strongest first. Only the first three can be "strong demand". */
export const DEMAND_SIGNALS = ["explicit_evaluation", "alternative_seeking", "competitor_dissatisfaction", "technical_requirement"] as const;
export type DemandSignal = (typeof DEMAND_SIGNALS)[number];
export const STRONG_DEMAND_SIGNALS: readonly DemandSignal[] = ["explicit_evaluation", "alternative_seeking", "competitor_dissatisfaction"];

export const CHANNEL_TYPES = ["directory", "newsletter", "community", "integration_marketplace", "partner_program", "open_source_integration"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

/** What a search is looking for, per track. */
export const SEARCH_ANGLES = ["segment_workflow", ...DEMAND_SIGNALS, ...CHANNEL_TYPES] as const;
export type SearchAngle = (typeof SEARCH_ANGLES)[number];

/** Qualitative labels, per track. Never a percentage. Anything weaker is rejected with a reason. */
export const OPPORTUNITY_LABELS = ["strong_demand", "possible_demand", "strong_fit", "plausible_fit", "ready_to_pursue", "worth_checking"] as const;
export type OpportunityLabel = (typeof OPPORTUNITY_LABELS)[number];
export const LABELS_BY_TRACK: Record<ResearchTrack, readonly [OpportunityLabel, OpportunityLabel]> = {
  demand: ["strong_demand", "possible_demand"],
  customers: ["strong_fit", "plausible_fit"],
  distribution: ["ready_to_pursue", "worth_checking"],
};
export const LABEL_TEXT: Record<OpportunityLabel, string> = {
  strong_demand: "Strong demand",
  possible_demand: "Possible demand",
  strong_fit: "Strong workflow fit",
  plausible_fit: "Plausible fit",
  ready_to_pursue: "Ready to pursue",
  worth_checking: "Worth checking",
};

/** Who the subject is to the founder. Competitors and vendors are never opportunities. */
export const RELATIONSHIPS = ["customer", "integration_partner", "channel"] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const SOURCE_PROVIDERS = ["firecrawl_web", "exa", "hackernews", "github"] as const;
export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

export const SOURCE_TYPES = ["forum_comment", "forum_post", "issue", "web_page", "repository"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

/** Only actions a founder can realistically and appropriately take. "Research further" is not one. */
export const ACTION_KINDS = [
  "reply_in_thread",
  "contact_company",
  "contact_person",
  "submit_listing",
  "pitch_newsletter",
  "join_community",
  "contribute_integration",
  "propose_partnership",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const REJECTION_REASONS = [
  "generic_evidence",
  "partner_not_customer",
  "self_reference",
  "direct_competitor",
  "builds_competitor",
  "builds_in_house",
  "competitor_launch",
  "competitor_marketing",
  "existing_customer",
  "channel_not_customer",
  "generic_article",
  "opaque_redirect",
  "hiring_post",
  "resolved",
  "stale",
  "workflow_without_fit",
  "incompatible",
  "self_hosting_required",
  "excluded_by_founder",
  "unverified_identity",
  "no_realistic_action",
  "not_relevant",
  "quote_not_found",
  "misattributed",
  "duplicate",
  "prompt_injection",
  "blocked_source",
  "unsafe_url",
  "fetch_failed",
  "not_assessed",
  "insufficient_evidence",
  "inactive_project",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

/** Plain-language labels, shared by the UI, eval reports and CSV exports. */
export const REJECTION_LABELS: Record<RejectionReason, string> = {
  self_reference: "The founder's own product or site",
  direct_competitor: "A competitor, not a customer",
  builds_competitor: "A project building a competing product",
  builds_in_house: "Plans to build this themselves",
  competitor_launch: "Someone launching a similar product",
  competitor_marketing: "Vendor or competitor marketing, not a customer",
  existing_customer: "Already uses the product",
  channel_not_customer: "A directory or channel, not a buyer",
  generic_article: "A generic article, list or video, not a person or company with the problem",
  opaque_redirect: "A search redirect link that can't be verified",
  hiring_post: "A hiring or job-seeking post",
  resolved: "The problem was already solved",
  stale: "Too old to act on",
  workflow_without_fit: "Related topic, but nothing the product actually does",
  generic_evidence: "Right industry, but their page shows no specific workflow",
  partner_not_customer: "A product or platform in your space: a possible partner, not a customer",
  incompatible: "The product can't solve the stated problem",
  self_hosting_required: "Needs self-hosting or open source; the product is a managed service",
  excluded_by_founder: "In an industry you excluded",
  unverified_identity: "Couldn't confirm who it is",
  no_realistic_action: "Real signal, but no appropriate way to act on it",
  not_relevant: "Screened out as irrelevant before assessment",
  quote_not_found: "The quoted text isn't in the source",
  misattributed: "The quote belongs to someone else in the thread",
  duplicate: "Duplicate of another result",
  prompt_injection: "The page tries to instruct AI readers",
  blocked_source: "A source we don't collect from",
  unsafe_url: "Unsafe or private address",
  fetch_failed: "Couldn't be read",
  not_assessed: "Not assessed (research budget reached)",
  insufficient_evidence: "Not enough evidence to judge",
  inactive_project: "Not a project with users (an exercise, template, fork, or no activity)",
};

/* ----------------------------------------------------------------------------
 * Founder context: corrections and preferences that steer research
 * ------------------------------------------------------------------------- */

const shortText = z.string().trim().max(200);

export const ACQUISITION_GOALS = ["first_customers", "more_customers", "win_switchers", "find_channels"] as const;
export type AcquisitionGoal = (typeof ACQUISITION_GOALS)[number];

export const CUSTOMER_TYPES = ["businesses", "developers", "prosumers", "consumers", "marketplace", "any"] as const;

/** What a "Research deeper" run should concentrate on. */
export const RESEARCH_FOCUS_AREAS = ["segments", "industries", "geography", "competitors", "pricing", "pain"] as const;
export type ResearchFocusArea = (typeof RESEARCH_FOCUS_AREAS)[number];
export const RESEARCH_FOCUS_LABELS: Record<ResearchFocusArea, string> = {
  segments: "Customer segments",
  industries: "Industries",
  geography: "Geographic markets",
  competitors: "Competitor discovery",
  pricing: "Pricing",
  pain: "Market pain",
};

export const researchFocusSchema = z.object({
  /** The founder's own words: what this run should investigate. Untrusted input to prompts. */
  objective: z.string().trim().max(400).optional(),
  areas: z.array(z.enum(RESEARCH_FOCUS_AREAS)).max(RESEARCH_FOCUS_AREAS.length).default([]),
  setAt: z.string().optional(),
});
export type ResearchFocus = z.infer<typeof researchFocusSchema>;

export const founderContextSchema = z.object({
  /** Who the founder wants to reach, in their words. */
  targetAudience: shortText.optional(),
  customerType: z.enum(CUSTOMER_TYPES).optional(),
  geography: shortText.optional(),
  /** Names or domains the founder considers competitors. */
  competitors: z.array(shortText.min(1)).max(8).default([]),
  excludedIndustries: z.array(shortText.min(1)).max(8).default([]),
  acquisitionGoal: z.enum(ACQUISITION_GOALS).optional(),
  /** Capabilities the analysis listed that the product does NOT have. */
  notSupported: z.array(shortText.min(1)).max(10).default([]),
  /** Capabilities the website didn't make clear. */
  extraCapabilities: z.array(shortText.min(1)).max(10).default([]),
  notes: z.string().trim().max(600).optional(),
  /** Set when a research run is started with an objective; cleared by a run without one. */
  researchFocus: researchFocusSchema.optional(),
  updatedAt: z.string().optional(),
});
export type FounderContext = z.infer<typeof founderContextSchema>;

/* ----------------------------------------------------------------------------
 * Strategy: how research adapts to the product
 * ------------------------------------------------------------------------- */

export const researchStrategySchema = z.object({
  archetype: z.enum(PRODUCT_ARCHETYPES),
  businessModel: z.string().max(200),
  buyer: z.string().max(200),
  endUser: z.string().max(200),
  buyingProcess: z.string().max(300),
  maturity: z.string().max(200).nullable(),
  workflows: z.array(z.string().max(200)).max(5),
  acquisitionChannels: z.array(z.string().max(200)).max(5),
  /** Hypotheses to test, not findings. */
  segments: z.array(z.object({ id: z.string().max(4), name: z.string().max(120), workflow: z.string().max(240), evidenceToLookFor: z.string().max(240) })).max(4),
  /** Words that name the product's category, used to spot competitors and competing projects. */
  categoryTerms: z.array(z.string().max(60)).max(6),
  /** Which sources each track uses, and why (deterministic policy). */
  sources: z.array(z.object({ provider: z.enum(SOURCE_PROVIDERS), tracks: z.array(z.enum(RESEARCH_TRACKS)), reason: z.string().max(300) })).max(SOURCE_PROVIDERS.length),
  /** The main job the product does for its buyer, from its value proposition (not a secondary feature). Absent on older runs. */
  coreJob: z.string().max(300).nullable().optional(),
  /** Whether the core job is stated on the site (observed) or our reading of it (inferred). */
  coreJobBasis: z.enum(["observed", "inferred"]).optional(),
  /** Neighbouring categories a buyer might also compare. */
  adjacentCategories: z.array(z.string().max(80)).max(4).optional(),
  /** Who it is NOT for: kinds of customer the product doesn't suit. */
  unsuitable: z.array(z.string().max(160)).max(4).optional(),
  /** What a customer needs before they can adopt it (e.g. "a website", "an existing email list"). */
  adoptionRequirements: z.array(z.string().max(160)).max(4).optional(),
});
export type ResearchStrategy = z.infer<typeof researchStrategySchema>;

/* ----------------------------------------------------------------------------
 * Evidence, competitors and opportunities
 * ------------------------------------------------------------------------- */

const httpUrl = z.string().max(2048).regex(/^https?:\/\//i, "must be an http(s) URL");

/** What a piece of evidence demonstrates. */
export const EVIDENCE_ROLES = ["need", "intent", "workflow", "existing_solution", "submission", "rules", "audience"] as const;

export const evidenceItemSchema = z.object({
  /** Canonical source URL. */
  url: httpUrl,
  title: z.string().max(300).nullable(),
  sourceType: z.enum(SOURCE_TYPES),
  provider: z.enum(SOURCE_PROVIDERS),
  role: z.enum(EVIDENCE_ROLES),
  /** The public handle or organisation that wrote it, only where the source structurally identifies the author. */
  author: z.string().max(120).nullable(),
  /** From provider metadata or the page's own metadata. Null when unknown; never the retrieval date. */
  publishedAt: z.string().nullable(),
  retrievedAt: z.string(),
  /** Verbatim from the source (normalised whitespace and quotation marks only). */
  excerpt: z.string().min(1).max(600),
  verification: z.literal("verified"),
  extractionMethod: z.enum(["structured_api", "page_scrape"]),
  /** sha256 prefix of the text the quote was checked against. */
  contentHash: z.string().max(64),
});
export type EvidenceItem = z.infer<typeof evidenceItemSchema>;

export const PRICING_MODELS = ["subscription", "usage_based", "transaction_fee", "freemium", "one_time", "free", "custom_quote", "not_published"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
export const PRICING_MODEL_LABELS: Record<PricingModel, string> = {
  subscription: "Subscription",
  usage_based: "Usage-based",
  transaction_fee: "Per-transaction fee",
  freemium: "Freemium",
  one_time: "One-time",
  free: "Free",
  custom_quote: "Custom quote",
  not_published: "Price not found",
};

/** A quote checked verbatim against the page it came from. */
export const quotedSchema = z.object({ text: z.string().min(1).max(300), url: httpUrl });

export const competitorProfileSchema = z.object({
  /** Who the competitor says it is for, in its own words. */
  audience: quotedSchema.nullable(),
  /** Capabilities its own pages state, each with its quote. */
  capabilities: z.array(z.object({ name: z.string().max(80), quote: quotedSchema })).max(5),
  pricing: z.object({
    model: z.enum(PRICING_MODELS),
    /** Price points as published, e.g. "$29/month Pro", "1% per trade". */
    summary: z.string().max(200).nullable(),
    quote: quotedSchema.nullable(),
  }),
  /** Which of the analysed product's capabilities it also states (server-matched, not model words). */
  sharedCapabilities: z.array(z.string().max(300)).max(4),
  /** Pages actually read for this profile. */
  pagesRead: z.array(httpUrl).max(3),
});
export type CompetitorProfile = z.infer<typeof competitorProfileSchema>;

export const COMPETITOR_KINDS = ["direct", "adjacent", "substitute", "open_source"] as const;

export const competitorSchema = z.object({
  name: z.string().min(1).max(120),
  domain: z.string().max(253).nullable(),
  url: httpUrl.nullable(),
  kind: z.enum(COMPETITOR_KINDS),
  /** founder: named by the founder. public: its own site confirms the name and overlapping work. */
  basis: z.enum(["founder", "public"]),
  /** Their own words (page title or description), verbatim. */
  positioning: z.string().max(400).nullable(),
  /** What overlaps with the analysed product, in terms both pages use. */
  overlap: z.array(z.string().max(40)).max(8),
  retrievedAt: z.string().nullable(),
  /** From the competitor's own pages (see competitorProfileSchema). Absent in older results. */
  profile: competitorProfileSchema.nullable().optional(),
});
export type Competitor = z.infer<typeof competitorSchema>;



/* ----------------------------------------------------------------------------
 * Market synthesis: built only from evidence this run already verified
 * ------------------------------------------------------------------------- */

export const painPointSchema = z.object({
  problem: z.string().min(1).max(240),
  /** repeated: two or more independent sources (different sites or authors). */
  frequency: z.enum(["repeated", "single"]),
  independentSources: z.number().int().min(1),
  evidence: z.array(z.object({ url: httpUrl, title: z.string().max(300).nullable(), excerpt: z.string().max(600), publishedAt: z.string().nullable(), opportunityId: z.string().max(64).nullable() })).min(1).max(4),
  /** How well the analysed product addresses it, judged against its stated capabilities. */
  addressed: z.enum(["direct", "partial", "unclear"]),
  note: z.string().max(300),
});
export type PainPoint = z.infer<typeof painPointSchema>;

export const marketGapSchema = z.object({
  observation: z.string().min(1).max(400),
  /** evidence: each part is backed by a cited finding. hypothesis: an inference to test. */
  basis: z.enum(["evidence", "hypothesis"]),
  /** Human-readable references to findings in this research (competitor names, pain points, sources). */
  supports: z.array(z.string().max(200)).max(4),
});
export type MarketGap = z.infer<typeof marketGapSchema>;

export const experimentSchema = z.object({
  title: z.string().min(1).max(120),
  what: z.string().max(400),
  why: z.string().max(400),
  who: z.string().max(240),
  how: z.string().max(500),
  metric: z.string().max(240),
  supports: z.array(z.string().max(200)).min(1).max(4),
});
export type Experiment = z.infer<typeof experimentSchema>;

/** The single most useful next move, written from cited findings (absent in older results). */
export const primaryMoveSchema = z.object({
  /** Short imperative headline, e.g. "Validate campaign tracking with marketing agencies". */
  title: z.string().min(1).max(90),
  /** One sentence: why, from this research. No invented numbers. */
  why: z.string().max(240),
  supports: z.array(z.string().max(200)).min(1).max(4),
});
export type PrimaryMove = z.infer<typeof primaryMoveSchema>;

export const marketSchema = z.object({
  primaryMove: primaryMoveSchema.nullable().optional(),
  painPoints: z.array(painPointSchema).max(6),
  gaps: z.array(marketGapSchema).max(4),
  experiments: z.array(experimentSchema).max(3),
  limitations: z.array(z.string().max(300)).max(6),
});
export type MarketSynthesis = z.infer<typeof marketSchema>;

/* ----------------------------------------------------------------------------
 * Named prospects
 *
 * Every customer or demand result names who it is. Profiles are listed only
 * when verified: linked from the prospect's own site, the source page they
 * wrote, or returned by an official API for that account. People at an
 * organisation are listed only when the organisation's own page names them
 * with their role. Nothing here is guessed or enriched.
 * ------------------------------------------------------------------------- */

export const PROFILE_KINDS = ["website", "x", "linkedin", "github", "hackernews", "youtube", "bluesky", "mastodon", "substack", "other"] as const;
export type ProfileKind = (typeof PROFILE_KINDS)[number];

export const profileLinkSchema = z.object({
  kind: z.enum(PROFILE_KINDS),
  url: httpUrl,
  /** own_site: linked from their own website. source_page: the page they wrote. provider_api: the account an official API returned. */
  verifiedVia: z.enum(["own_site", "source_page", "provider_api"]),
});
export type ProfileLink = z.infer<typeof profileLinkSchema>;

export const namedPersonSchema = z.object({
  name: z.string().min(2).max(120),
  role: z.string().max(160).nullable(),
  /** The organisation's own page that names them. */
  sourceUrl: httpUrl,
  /** Text from that page containing the name (and role, when given). */
  quote: z.string().max(300),
  /** Why this person, in plain words (their role matches who decides, or they lead the company). Never a claim about intent. */
  relevance: z.string().max(240).nullable().optional(),
});
export type NamedPerson = z.infer<typeof namedPersonSchema>;

export const prospectSchema = z.object({
  kind: z.enum(["person", "organization"]),
  name: z.string().min(1).max(160),
  /** Role, industry or what the business does, in the source's words or a plain summary of them. */
  description: z.string().max(300).nullable(),
  website: httpUrl.nullable(),
  profiles: z.array(profileLinkSchema).max(8),
  /** Decision-makers named on the organisation's own pages. */
  people: z.array(namedPersonSchema).max(5),
  /** active_demand: they asked, complained or sought an alternative in their own words. inferred_fit: they match the buyer, nothing more. */
  basis: z.enum(["active_demand", "inferred_fit"]),
});
export type Prospect = z.infer<typeof prospectSchema>;

/** How well the product matches what the prospect demonstrably does. Independent of intent. */
export const FIT_LEVELS = ["strong", "moderate", "weak"] as const;
/** Whether the prospect has expressed anything themselves. Independent of fit. */
export const INTENT_LEVELS = ["none", "problem_stated", "seeking_solution", "budget_stated"] as const;
/** How reliable and specific the supporting source is. */
export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;
export const prospectAssessmentSchema = z.object({
  fit: z.object({ level: z.enum(FIT_LEVELS), explanation: z.string().max(400) }),
  intent: z.object({ level: z.enum(INTENT_LEVELS), explanation: z.string().max(300) }),
  confidence: z.object({ level: z.enum(CONFIDENCE_LEVELS), reasons: z.array(z.string().max(160)).min(1).max(4) }),
});
export type ProspectAssessment = z.infer<typeof prospectAssessmentSchema>;
export const FIT_TEXT: Record<(typeof FIT_LEVELS)[number], string> = { strong: "Strong fit", moderate: "Moderate fit", weak: "Weak fit" };
export const INTENT_TEXT: Record<(typeof INTENT_LEVELS)[number], string> = {
  none: "No intent shown",
  problem_stated: "Problem stated",
  seeking_solution: "Seeking a solution",
  budget_stated: "Mentions paying",
};
export const CONFIDENCE_TEXT: Record<(typeof CONFIDENCE_LEVELS)[number], string> = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

export const opportunitySchema = z.object({
  /** Stable across re-runs: derived from the canonical source URL. */
  id: z.string().min(8).max(64),
  track: z.enum(RESEARCH_TRACKS),
  label: z.enum(OPPORTUNITY_LABELS),
  relationship: z.enum(RELATIONSHIPS),
  /** Why it is ranked where it is, one short line each. */
  rankingReasons: z.array(z.string().max(200)).min(1).max(7),
  subject: z.object({
    name: z.string().min(1).max(160),
    kind: z.enum(["person", "company", "project", "community", "publication", "directory", "platform"]),
    url: httpUrl.nullable(),
    /** How we know who this is. */
    identity: z.enum(["handle", "named_on_own_site", "domain_only", "channel_page", "named_on_listing"]),
  }),
  /** The problem (demand), the workflow (customers) or the channel (distribution), paraphrased. */
  summary: z.string().min(1).max(400),
  evidence: z.array(evidenceItemSchema).min(1).max(4),
  /** direct: the product solves the stated problem. partial: it helps with part of it. */
  compatibility: z.enum(["direct", "partial"]),
  /** Profile capabilities (not the model's words) that address the specific requirement. At most three. */
  matchedCapabilities: z.array(z.string().max(300)).max(3),
  fitExplanation: z.string().max(500),
  limitations: z.array(z.string().max(300)).max(3),
  recency: z.enum(["recent", "older", "unknown"]),
  ageDays: z.number().int().min(0).nullable(),
  demand: z
    .object({
      signal: z.enum(DEMAND_SIGNALS),
      buyingIntent: z.enum(["stated", "not_stated"]),
      resolution: z.enum(["appears_unresolved", "unknown"]),
      competitor: z.string().max(120).nullable(),
    })
    .nullable(),
  account: z
    .object({
      workflow: z.string().max(300),
      /** Only when their own page names it. */
      existingSolution: z.string().max(200).nullable(),
      adoptionFriction: z.string().max(300).nullable(),
      /** A hypothesis about who decides, never a named person. */
      decisionMakerRole: z.string().max(120).nullable(),
      /** Only a route the organisation itself publishes on its own site. */
      contactRoute: z.object({ kind: z.enum(["contact_page", "role_email"]), value: z.string().max(300) }).nullable(),
      outreachAngle: z.string().max(400).nullable(),
    })
    .nullable(),
  channel: z
    .object({
      type: z.enum(CHANNEL_TYPES),
      /** Whether the page itself shows how to get in (submit, sponsor, apply, contribute). */
      submission: z.enum(["verified", "not_found"]),
      /** Verbatim rule text from the channel, when found. */
      rules: z.string().max(400).nullable(),
      promotionAllowed: z.enum(["yes", "restricted", "unknown"]),
      audienceFit: z.string().max(300),
    })
    .nullable(),
  uncertainties: z.array(z.string().max(300)).min(1).max(4),
  action: z.object({
    kind: z.enum(ACTION_KINDS),
    summary: z.string().min(1).max(400),
    /** Community norms to respect, e.g. "disclose that you built it". */
    caution: z.string().max(300).nullable(),
  }),
  /** Editable first message, only where a message is appropriate. Never sent automatically. */
  messageDraft: z.string().max(1200).nullable(),
  discoveredVia: z.object({ provider: z.enum(SOURCE_PROVIDERS), track: z.enum(RESEARCH_TRACKS), angle: z.enum(SEARCH_ANGLES), query: z.string().max(300) }),
  /** Who this is, for customer and demand results. Absent on channels and on results from before named prospects. */
  prospect: prospectSchema.nullable().optional(),
  /** Three independent judgements. Absent on results from before they existed. */
  assessment: prospectAssessmentSchema.optional(),
});
export type Opportunity = z.infer<typeof opportunitySchema>;

export const rejectedCandidateSchema = z.object({
  url: httpUrl,
  title: z.string().max(300).nullable(),
  provider: z.enum(SOURCE_PROVIDERS),
  track: z.enum(RESEARCH_TRACKS),
  reason: z.enum(REJECTION_REASONS),
  detail: z.string().max(300).nullable(),
});
export type RejectedCandidate = z.infer<typeof rejectedCandidateSchema>;

export const usageSchema = z.object({
  firecrawlSearches: z.number().int().min(0),
  firecrawlScrapes: z.number().int().min(0),
  firecrawlCredits: z.number().min(0),
  hnRequests: z.number().int().min(0),
  githubRequests: z.number().int().min(0),
  /** Exa searches (optional provider; 0 when not configured). */
  exaRequests: z.number().int().min(0).default(0),
  /** Cost reported by Exa itself (costDollars.total), when it reports one. */
  exaReportedUsd: z.number().min(0).default(0),
  /** GitHub repository look-ups (part of githubRequests). */
  repoChecks: z.number().int().min(0).default(0),
  /** Competitor homepage and pricing reads (part of firecrawlScrapes, from their own allowance). */
  competitorReads: z.number().int().min(0).default(0),
  llmCalls: z.number().int().min(0),
  llmInputTokens: z.number().int().min(0),
  llmOutputTokens: z.number().int().min(0),
  cacheHits: z.number().int().min(0),
  duplicatesAvoided: z.number().int().min(0),
  /** From documented list prices; an estimate, not a bill. */
  estimatedUsd: z.number().min(0),
  /** Null: no provider reported an actual charge. */
  actualUsd: z.number().min(0).nullable(),
});
export type ResearchUsage = z.infer<typeof usageSchema>;

const count = z.number().int().min(0);

export const researchMetricsSchema = z.object({
  queries: count,
  candidatesDiscovered: count,
  /** Removed by deterministic rules from search metadata alone (no cost). */
  screenedOut: count,
  /** Removed by the low-cost model triage. */
  triagedOut: count,
  /** Sources whose full text the model assessed. */
  assessed: count,
  /** Candidates that passed screening and triage but weren't assessed (budget). */
  eligibleNotAssessed: count,
  /** GitHub candidates removed after looking up the repository (or unchecked for budget). */
  repositoriesRejected: z.number().int().min(0).default(0),
  sourcesFetched: count,
  verifiedEvidence: count,
  qualifiedOpportunities: count,
  duplicatesRejected: count,
  byTrack: z.partialRecord(z.enum(RESEARCH_TRACKS), z.object({ queries: count, candidates: count, assessed: count, qualified: count })),
  byLabel: z.partialRecord(z.enum(OPPORTUNITY_LABELS), count),
  rejectionReasons: z.partialRecord(z.enum(REJECTION_REASONS), count),
  byProvider: z.partialRecord(z.enum(SOURCE_PROVIDERS), z.object({ requests: z.number().int(), results: z.number().int(), failed: z.number().int() })),
  durationMs: count,
});
export type ResearchMetrics = z.infer<typeof researchMetricsSchema>;

export const plannedQuerySchema = z.object({
  track: z.enum(RESEARCH_TRACKS),
  angle: z.enum(SEARCH_ANGLES),
  provider: z.enum(SOURCE_PROVIDERS),
  query: z.string().min(1).max(300),
  /** The customer segment hypothesis this query tests (customers track). */
  segment: z.string().max(4).nullable(),
  /** Why this query should find this kind of result. */
  rationale: z.string().max(300),
});
export type PlannedQuery = z.infer<typeof plannedQuerySchema>;

export const opportunityResearchSchema = z.object({
  version: z.literal(OPPORTUNITY_SCHEMA_VERSION),
  generatedAt: z.string(),
  completeness: z.enum(["complete", "partial"]),
  /** What the research understood the product to do (from the profile plus founder corrections). */
  productSummary: z.object({
    name: z.string().max(200),
    category: z.string().max(300).nullable(),
    capabilities: z.array(z.string().max(300)).max(16),
    founderContextUsed: z.boolean(),
  }),
  strategy: researchStrategySchema,
  competitors: z.array(competitorSchema).max(10),
  /** Substitutes the model suggested that have no website to verify (e.g. spreadsheets). Hypotheses. */
  substitutes: z.array(z.string().max(160)).max(5),
  plan: z.array(plannedQuerySchema).max(30),
  /** Grouped by track (customers, demand, distribution), best first within each. */
  opportunities: z.array(opportunitySchema).max(60),
  rejected: z.array(rejectedCandidateSchema).max(200),
  metrics: researchMetricsSchema,
  usage: usageSchema,
  limitations: z.array(z.string().max(300)).max(12),
  /** Pain points, gaps and experiments; absent in results made before it existed. */
  market: marketSchema.nullable().optional(),
});
export type OpportunityResearch = z.infer<typeof opportunityResearchSchema>;

/** Ranking order of labels, best first. */
export const LABEL_ORDER: Record<OpportunityLabel, number> = {
  strong_demand: 0,
  strong_fit: 0,
  ready_to_pursue: 0,
  possible_demand: 1,
  plausible_fit: 1,
  worth_checking: 1,
};
