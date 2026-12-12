import { z } from "zod";

/**
 * Real-company prospect research.
 *
 * Every prospect is a real company found by web search, whose own website we
 * read. A prospect is only kept when:
 * - its domain was read and the page we read stayed on that domain,
 * - its name appears on its own pages,
 * - at least one quote from its pages (checked character by character)
 *   connects it to a use case of the analysed product.
 *
 * Fit and buying intent are kept apart. "fit" says how well the company
 * matches a customer segment; "intent" is "public_signal" only when a quoted
 * public signal (a stated problem, a launch, a hiring need, a request for a
 * tool) was found, otherwise "unknown". Nothing here ever says a company is
 * looking to buy.
 *
 * Bump PROSPECT_SCHEMA_VERSION when the shape changes; older documents must
 * keep parsing.
 */
export const PROSPECT_SCHEMA_VERSION = 1;

export const SIGNAL_TYPES = ["public_problem", "product_launch", "job_posting", "integration_or_workflow", "tool_request"] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const FIT_LEVELS = ["strong", "possible"] as const;
export type FitLevel = (typeof FIT_LEVELS)[number];

const httpUrl = z
  .string()
  .max(2048)
  .regex(/^https?:\/\//i, "must be an http(s) URL");

export const prospectEvidenceSchema = z.object({
  quote: z.string().min(1).max(500),
  url: httpUrl,
  pageTitle: z.string().max(300).nullable(),
});

export const prospectSchema = z.object({
  /** Registrable domain, also the stable id. */
  domain: z.string().min(3).max(253),
  companyName: z.string().min(1).max(120),
  websiteUrl: httpUrl,
  description: z.string().max(400),
  segment: z.string().min(1).max(200),
  useCase: z.string().min(1).max(300),
  whyItMightBenefit: z.string().max(500),
  evidence: z.array(prospectEvidenceSchema).min(1).max(3),
  signal: z
    .object({
      type: z.enum(SIGNAL_TYPES),
      summary: z.string().max(300),
      quote: z.string().min(1).max(500),
      url: httpUrl,
      /** As written on the page, only when it appears there. */
      date: z.string().max(60).nullable(),
    })
    .nullable(),
  intent: z.enum(["public_signal", "unknown"]),
  fit: z.enum(FIT_LEVELS),
  /** The rubric, line by line: segment, use case, evidence, signal. */
  fitReasons: z.array(z.string().max(200)).max(5),
  approachRole: z.string().max(120),
  /** A contact page or company profile linked from the company's own site. Never a personal address. */
  publicContact: z
    .object({ kind: z.enum(["contact_page", "company_profile"]), url: httpUrl })
    .nullable(),
  outreachAngle: z.string().max(300),
  outreachDraft: z.string().max(900).nullable(),
  sources: z.array(z.object({ url: httpUrl, title: z.string().max(300).nullable() })).min(1).max(4),
  researchedAt: z.string(),
});
export type Prospect = z.infer<typeof prospectSchema>;

export const DISCARD_REASONS = [
  "not_a_company",
  "competitor_or_vendor",
  "no_verified_evidence",
  "unverified_identity",
  "weak_fit",
  "duplicate",
  "unreadable",
  "unsafe",
  "addressed_to_ai",
] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];

export const prospectResearchSchema = z.object({
  version: z.number().int().min(1),
  generatedAt: z.string(),
  /** "partial" when some searches or reads failed, or the budget ran out. */
  completeness: z.enum(["complete", "partial"]),
  segments: z
    .array(z.object({ name: z.string().max(200), criteria: z.string().max(400), queries: z.array(z.string().max(200)).max(4) }))
    .max(4),
  prospects: z.array(prospectSchema).max(10),
  stats: z.object({
    queries: z.number().int().min(0),
    searchResults: z.number().int().min(0),
    candidates: z.number().int().min(0),
    pagesRead: z.number().int().min(0),
    discarded: z.partialRecord(z.enum(DISCARD_REASONS), z.number().int().min(0)),
  }),
  limitations: z.array(z.string().max(300)).max(8),
  usage: z.object({
    searchCredits: z.number().min(0),
    scrapeCredits: z.number().min(0),
    llmCalls: z.number().int().min(0),
    llmTokens: z.number().int().min(0),
  }),
});
export type ProspectResearch = z.infer<typeof prospectResearchSchema>;

export const RESEARCH_STEPS = ["plan", "search", "read", "assess", "done"] as const;
export type ResearchStep = (typeof RESEARCH_STEPS)[number];
export type ResearchStatus = "queued" | "running" | "completed" | "failed";

/** What the browser sees about a research run. Never contains raw page text or provider errors. */
export type ResearchView = {
  status: ResearchStatus;
  step: ResearchStep;
  startedAt: string;
  updatedAt: string;
  progress: { queries: number; candidates: number; pagesRead: number; pagesPlanned: number };
  result: ProspectResearch | null;
  error: { code: string; title: string; message: string; retryable: boolean } | null;
};
