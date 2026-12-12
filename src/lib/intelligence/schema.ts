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
 */
export const PROFILE_SCHEMA_VERSION = 1;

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
  messagingWeaknesses: z
    .array(
      z.object({
        issue: z.string().describe("The weakness in a short sentence."),
        explanation: z.string().describe("Why it might cost the founder customers."),
        evidence: evidenceOut,
        sources: sourceIdsOut,
      }),
    )
    .describe("Up to 4 potential weaknesses in how the website communicates."),
  missingInformation: z
    .array(z.string())
    .describe("Up to 6 things a prospective customer would want to know that the website does not make clear."),
  positioningRecommendation: z.object({
    recommendation: z.string().describe("One specific, actionable change to the positioning."),
    rationale: z.string().describe("Why, grounded in what the website says."),
    howToValidate: z.string().describe("A cheap way for the founder to check this before committing."),
    sources: sourceIdsOut,
  }),
  uncertainties: z.array(z.string()).describe("Up to 5 assumptions or uncertainties in this analysis."),
});

export type ProductProfileOutput = z.infer<typeof productProfileOutputSchema>;

export const customerInsightsOutputSchema = z.object({
  segments: z
    .array(
      z.object({
        name: z.string().describe("A specific segment, e.g. 'Independent cafés with 2-5 locations'."),
        description: z.string().describe("Who they are, in one sentence."),
        whyTheyFit: z.string().describe("Why this product fits them, grounded in the website."),
        painPoints: z.array(z.string()).describe("Up to 3 pains this segment likely feels."),
        buyingMotivations: z.array(z.string()).describe("Up to 3 reasons they would pay."),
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
    .max(4),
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
  buyingMotivations: z.array(z.string().max(300)).max(3),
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
