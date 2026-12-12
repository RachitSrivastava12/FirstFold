import { z } from "zod";

/**
 * Structured product intelligence.
 *
 * Two layers per document:
 * - `*OutputSchema` is what we ask the model for. It avoids nullables, length
 *   keywords and unions so it works with strict structured output across
 *   providers; "unknown" is expressed as an empty string plus `basis`.
 * - The domain schema is what we persist and render, after the server has
 *   normalised empties to null, capped list sizes, dropped citations to sources
 *   that don't exist, and checked every quoted piece of evidence against the
 *   page text (`verified`).
 *
 * Bump PROFILE_SCHEMA_VERSION whenever the domain shape changes.
 *
 * Version history (rows of every version must stay readable):
 * - 1: product profile (with messaging weaknesses) and customer insights with
 *   a single `buyingMotivations` list.
 * - 2: adds the website assessment (stored next to the profile), moves website
 *   critique out of the profile, and splits customer motivations into
 *   adoption drivers and purchase triggers.
 */
export const PROFILE_SCHEMA_VERSION = 2;

/* ----------------------------------------------------------------------------
 * Model output schemas
 * ------------------------------------------------------------------------- */

const sourceIdsOut = z
  .array(z.string())
  .describe('IDs of the sources this is based on, e.g. ["S1"]. Use only IDs that appear in the provided sources.');

const evidenceOut = z
  .string()
  .describe(
    "A short quote (under 30 words) copied character-for-character from the cited source that supports the claim. Empty string when nothing on the website states it.",
  );

const factOut = z.object({
  value: z.string().describe("The answer in one or two plain sentences. Empty string when unknown."),
  basis: z
    .enum(["observed", "inferred", "unknown"])
    .describe(
      "observed: stated on the website (evidence required). inferred: a reasonable reading of the website that it does not state outright. unknown: the website does not say.",
    ),
  evidence: evidenceOut,
  sources: sourceIdsOut,
});

const itemOut = z.object({
  value: z.string(),
  basis: z.enum(["observed", "inferred"]),
  evidence: evidenceOut,
  sources: sourceIdsOut,
});

export const productProfileOutputSchema = z.object({
  productName: factOut,
  description: factOut.describe("What the product does, in plain language."),
  category: factOut.describe("The product category, e.g. 'Scheduling software for restaurants'."),
  valueProposition: factOut.describe("The core value proposition the website currently communicates."),
  primaryProblem: factOut.describe("The main problem the product solves for its users."),
  secondaryProblems: z.array(itemOut).describe("Up to 4 other problems the product solves."),
  capabilities: z.array(itemOut).describe("Up to 10 capabilities or features the website explicitly describes."),
  targetAudience: factOut.describe("Who the website says or implies the product is for."),
  businessModel: factOut.describe("How the product appears to make money (subscription, usage-based, services, ...)."),
  pricing: factOut.describe("Pricing exactly as shown on the website. Unknown if no pricing is shown."),
  currentPositioning: factOut.describe("How the product positions itself against alternatives today."),
  differentiators: z.array(itemOut).describe("Up to 5 differentiators the website itself claims or shows."),
  callsToAction: z
    .array(
      z.object({
        label: z.string().describe("The button or link text exactly as written."),
        purpose: z.string().describe("What it asks the visitor to do, e.g. start a trial, book a demo."),
        evidence: evidenceOut,
        sources: sourceIdsOut,
      }),
    )
    .describe("Up to 4 primary calls to action."),
  missingInformation: z
    .array(z.string())
    .describe(
      "Up to 5 things a prospective customer would want to know that the provided pages do not make clear. Only the provided pages were read, so never claim something is absent from the whole website.",
    ),
  positioningRecommendation: z.object({
    recommendation: z
      .string()
      .describe("One specific, actionable change to the positioning: who it's for, what it replaces, or why it wins. Not a cosmetic or copy-detail fix."),
    rationale: z.string().describe("Why, grounded in what the website says."),
    howToValidate: z.string().describe("A cheap way for the founder to check this before committing."),
    sources: sourceIdsOut,
  }),
  uncertainties: z.array(z.string()).describe("Up to 5 assumptions or uncertainties in this analysis."),
});

export type ProductProfileOutput = z.infer<typeof productProfileOutputSchema>;

export const HEALTH_DIMENSIONS = [
  "messaging_clarity",
  "audience_clarity",
  "value_proposition",
  "cta_clarity",
  "trust_credibility",
  "pricing_clarity",
] as const;
export type HealthDimension = (typeof HEALTH_DIMENSIONS)[number];

export const HEALTH_STATUSES = ["clear", "needs_attention", "insufficient_evidence", "not_applicable"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const FIX_PRIORITIES = ["high", "medium", "low"] as const;
export type FixPriority = (typeof FIX_PRIORITIES)[number];

const verbatimOut = z.object({
  text: z.string().describe("Copied character-for-character from the cited source. Empty string if you can't identify it."),
  sources: sourceIdsOut,
});

const rewriteOut = z.object({
  verdict: z
    .enum(["keep", "revise", "insufficient_evidence"])
    .describe("keep: the current copy already works. revise: a clearly better version exists. insufficient_evidence: the current copy couldn't be identified."),
  proposed: z.string().describe("The suggested replacement when verdict is revise; otherwise empty string."),
  rationale: z.string().describe("One sentence: why keep it, or what the new version does better."),
});

/** The homepage as a first-time visitor experiences it. Produced in the same call as the product profile. */
export const websiteAssessmentOutputSchema = z.object({
  firstImpression: z.object({
    headline: verbatimOut.describe("The homepage's main headline (usually the first H1)."),
    subheadline: verbatimOut.describe("The sentence directly supporting the headline."),
    primaryCta: verbatimOut.describe("The main call-to-action button label in the hero."),
    summary: z
      .string()
      .describe("One or two sentences: what a first-time visitor understands within five seconds, and what stays unclear."),
  }),
  health: z
    .array(
      z.object({
        dimension: z.enum(HEALTH_DIMENSIONS),
        status: z.enum(HEALTH_STATUSES),
        finding: z.string().describe("One sentence explaining the status, specific to this website."),
        evidence: evidenceOut,
        sources: sourceIdsOut,
      }),
    )
    .describe("Exactly one entry per dimension, in the listed order."),
  strengths: z
    .array(
      z.object({
        title: z.string().describe("What works, in under 8 words."),
        whyItMatters: z.string().describe("One sentence on why it helps a prospective customer decide."),
        evidence: evidenceOut,
        sources: sourceIdsOut,
      }),
    )
    .describe("Up to 3 of the strongest things the website does well. Each needs a quote."),
  fixes: z
    .array(
      z.object({
        title: z.string().describe("An imperative, specific action in under 10 words."),
        priority: z.enum(FIX_PRIORITIES),
        problem: z.string().describe("What you observed, in one sentence."),
        whyItMatters: z.string().describe("Why it could cost customers, in one sentence. Never cite a percentage or measured outcome."),
        suggestion: z.string().describe("The concrete change to make."),
        howToValidate: z.string().describe("A cheap way to check this change works before committing."),
        evidence: evidenceOut,
        sources: sourceIdsOut,
      }),
    )
    .describe("Up to 5 improvements, most important first. No duplicates, no cosmetic nitpicks."),
  messaging: z.object({
    headline: rewriteOut,
    subheadline: rewriteOut,
    primaryCta: rewriteOut,
  }),
});

export type WebsiteAssessmentOutput = z.infer<typeof websiteAssessmentOutputSchema>;

/** Stage 2 asks for both in one structured call to avoid an extra model request. */
export const productUnderstandingOutputSchema = z.object({
  profile: productProfileOutputSchema,
  website: websiteAssessmentOutputSchema,
});

export type ProductUnderstandingOutput = z.infer<typeof productUnderstandingOutputSchema>;

export const customerInsightsOutputSchema = z.object({
  segments: z
    .array(
      z.object({
        name: z.string().describe("A specific segment, e.g. 'Independent cafés with 2-5 locations'."),
        description: z.string().describe("Who they are, in one sentence."),
        whyTheyFit: z.string().describe("Why this product fits them, grounded in the website."),
        painPoints: z.array(z.string()).describe("Up to 3 pains this segment likely feels."),
        adoptionDrivers: z
          .array(z.string())
          .describe("Up to 3 reasons they would try or start using it (e.g. a free tier, quick setup). Low-commitment reasons belong here."),
        purchaseTriggers: z
          .array(z.string())
          .describe(
            "Up to 3 situations or outcomes that would make them pay (e.g. outgrowing a limit, a business risk). Never list free access or a free tier here.",
          ),
        signals: z
          .array(z.object({ evidence: evidenceOut, sources: sourceIdsOut }))
          .describe("Up to 2 quotes from the website that point to this segment. Empty if none."),
        confidence: z.enum(["high", "medium", "low"]),
        howToValidate: z.string().describe("One concrete way to check this segment is real."),
      }),
    )
    .describe("2 to 4 potential ideal customer segments, most promising first."),
  assumptions: z.array(z.string()).describe("Up to 4 assumptions behind these segments."),
});

export type CustomerInsightsOutput = z.infer<typeof customerInsightsOutputSchema>;

/* ----------------------------------------------------------------------------
 * Domain schemas (persisted and rendered)
 * ------------------------------------------------------------------------- */

export const basisSchema = z.enum(["observed", "inferred", "unknown"]);
export type Basis = z.infer<typeof basisSchema>;

const sourceIds = z.array(z.string().regex(/^S\d{1,2}$/)).max(8);

export const factSchema = z.object({
  value: z.string().max(1200).nullable(),
  basis: basisSchema,
  evidence: z.string().max(600).nullable(),
  sources: sourceIds,
  /** True when the evidence quote was found in the cited source text. */
  verified: z.boolean(),
});
export type Fact = z.infer<typeof factSchema>;

export const itemSchema = z.object({
  value: z.string().max(600),
  basis: z.enum(["observed", "inferred"]),
  evidence: z.string().max(600).nullable(),
  sources: sourceIds,
  verified: z.boolean(),
});
export type Item = z.infer<typeof itemSchema>;

export const productProfileSchema = z.object({
  websiteUrl: z.url(),
  productName: factSchema,
  description: factSchema,
  category: factSchema,
  valueProposition: factSchema,
  primaryProblem: factSchema,
  secondaryProblems: z.array(itemSchema).max(4),
  capabilities: z.array(itemSchema).max(10),
  targetAudience: factSchema,
  businessModel: factSchema,
  pricing: factSchema,
  currentPositioning: factSchema,
  differentiators: z.array(itemSchema).max(5),
  callsToAction: z
    .array(
      z.object({
        label: z.string().max(200),
        purpose: z.string().max(400),
        evidence: z.string().max(600).nullable(),
        sources: sourceIds,
        verified: z.boolean(),
      }),
    )
    .max(4),
  /**
   * Version 1 only. From version 2 website critique lives in the website
   * assessment; kept here so older analyses still render.
   */
  messagingWeaknesses: z
    .array(
      z.object({
        issue: z.string().max(400),
        explanation: z.string().max(800),
        evidence: z.string().max(600).nullable(),
        sources: sourceIds,
        verified: z.boolean(),
      }),
    )
    .max(4)
    .default([]),
  missingInformation: z.array(z.string().max(400)).max(6),
  positioningRecommendation: z.object({
    recommendation: z.string().min(1).max(800),
    rationale: z.string().max(1200),
    howToValidate: z.string().max(800),
    sources: sourceIds,
  }),
  uncertainties: z.array(z.string().max(400)).max(5),
});
export type ProductProfile = z.infer<typeof productProfileSchema>;

export const customerSegmentSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(600),
  whyTheyFit: z.string().max(1000),
  painPoints: z.array(z.string().max(300)).max(3),
  /** Version 1 only: try-and-pay motivations mixed together. */
  buyingMotivations: z.array(z.string().max(300)).max(3).default([]),
  /** Version 2: why they'd start using it. */
  adoptionDrivers: z.array(z.string().max(300)).max(3).default([]),
  /** Version 2: why they'd pay. */
  purchaseTriggers: z.array(z.string().max(300)).max(3).default([]),
  signals: z
    .array(z.object({ evidence: z.string().max(600), sources: sourceIds, verified: z.boolean() }))
    .max(2),
  confidence: z.enum(["high", "medium", "low"]),
  howToValidate: z.string().max(600),
});
export type CustomerSegment = z.infer<typeof customerSegmentSchema>;

export const customerInsightsSchema = z.object({
  segments: z.array(customerSegmentSchema).min(1).max(4),
  assumptions: z.array(z.string().max(400)).max(4),
});
export type CustomerInsights = z.infer<typeof customerInsightsSchema>;

const verbatimSchema = z.object({
  text: z.string().min(1).max(600),
  sources: sourceIds,
});

const rewriteSchema = z.object({
  /** Verbatim current copy, only when it was found in the page text. */
  current: verbatimSchema.nullable(),
  verdict: z.enum(["keep", "revise", "insufficient_evidence"]),
  proposed: z.string().min(1).max(400).nullable(),
  rationale: z.string().max(600),
});
export type MessagingRewrite = z.infer<typeof rewriteSchema>;

const quoted = {
  evidence: z.string().max(600).nullable(),
  sources: sourceIds,
  verified: z.boolean(),
};

export const websiteAssessmentSchema = z.object({
  firstImpression: z.object({
    headline: verbatimSchema.nullable(),
    subheadline: verbatimSchema.nullable(),
    primaryCta: verbatimSchema.nullable(),
    summary: z.string().max(800),
  }),
  health: z
    .array(
      z.object({
        dimension: z.enum(HEALTH_DIMENSIONS),
        status: z.enum(HEALTH_STATUSES),
        finding: z.string().max(600),
        ...quoted,
      }),
    )
    .length(HEALTH_DIMENSIONS.length),
  strengths: z.array(z.object({ title: z.string().min(1).max(200), whyItMatters: z.string().max(600), ...quoted })).max(3),
  fixes: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        priority: z.enum(FIX_PRIORITIES),
        problem: z.string().max(600),
        whyItMatters: z.string().max(600),
        suggestion: z.string().min(1).max(800),
        howToValidate: z.string().max(600),
        ...quoted,
      }),
    )
    .max(5),
  messaging: z.object({ headline: rewriteSchema, subheadline: rewriteSchema, primaryCta: rewriteSchema }),
});
export type WebsiteAssessment = z.infer<typeof websiteAssessmentSchema>;
export type WebsiteFix = WebsiteAssessment["fixes"][number];
export type HealthCheck = WebsiteAssessment["health"][number];

export type LlmUsage = {
  provider: "gemini" | "openrouter";
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** USD when the provider reports it (OpenRouter); null otherwise (Gemini doesn't report cost). */
  costUsd: number | null;
  attempts: number;
};
