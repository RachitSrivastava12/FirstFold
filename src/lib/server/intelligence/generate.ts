import {
  customerInsightsOutputSchema,
  customerInsightsSchema,
  productProfileOutputSchema,
  productProfileSchema,
  type CustomerInsights,
  type CustomerInsightsOutput,
  type Fact,
  type Item,
  type LlmUsage,
  type ProductProfile,
  type ProductProfileOutput,
} from "@/lib/intelligence/schema";
import { AppError } from "@/lib/server/app-error";
import type { ExtractedSource } from "@/lib/server/extraction/website";
import {
  buildSourceIndex,
  validSourceKeys,
  verifyEvidence,
  type SourceIndex,
} from "@/lib/server/intelligence/evidence";
import { customerInsightsMessages, productProfileMessages } from "@/lib/server/intelligence/prompts";
import { generateStructured } from "@/lib/server/llm";

export type GenerateDeps = {
  llm?: typeof generateStructured;
  /** Absolute deadline (ms since epoch) inherited from the request. */
  deadline?: number;
};

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

type RawFact = ProductProfileOutput["productName"];
type RawItem = ProductProfileOutput["capabilities"][number];

function normalizeFact(index: SourceIndex, raw: RawFact): Fact {
  const sources = validSourceKeys(index, raw.sources);
  const value = raw.value.trim();
  if (raw.basis === "unknown" || value === "") {
    return { value: null, basis: "unknown", evidence: null, sources: [], verified: false };
  }
  const evidence = raw.evidence.trim();
  const verified = evidence !== "" && verifyEvidence(index, evidence, sources);
  return {
    value: clip(value, 1200),
    // A claim is only "observed" if we could find its quote on the page.
    basis: raw.basis === "observed" && !verified ? "inferred" : raw.basis,
    evidence: verified ? clip(evidence, 600) : null,
    sources,
    verified,
  };
}

function normalizeItems(index: SourceIndex, raw: RawItem[], max: number): Item[] {
  return raw
    .filter((item) => item.value.trim() !== "")
    .map((item) => {
      const sources = validSourceKeys(index, item.sources);
      const evidence = item.evidence.trim();
      const verified = evidence !== "" && verifyEvidence(index, evidence, sources);
      return {
        value: clip(item.value, 600),
        basis: item.basis === "observed" && !verified ? ("inferred" as const) : item.basis,
        evidence: verified ? clip(evidence, 600) : null,
        sources,
        verified,
      };
    })
    .slice(0, max);
}

function cleanList(values: string[], max: number, length: number): string[] {
  return values.map((value) => value.trim()).filter(Boolean).slice(0, max).map((value) => clip(value, length));
}

/** Turns raw model output into a verified domain profile. Pure, so it's unit-tested directly. */
export function normalizeProductProfile(
  raw: ProductProfileOutput,
  websiteUrl: string,
  sources: ExtractedSource[],
): ProductProfile {
  const index = buildSourceIndex(sources);
  const profile: ProductProfile = {
    websiteUrl,
    productName: normalizeFact(index, raw.productName),
    description: normalizeFact(index, raw.description),
    category: normalizeFact(index, raw.category),
    valueProposition: normalizeFact(index, raw.valueProposition),
    primaryProblem: normalizeFact(index, raw.primaryProblem),
    secondaryProblems: normalizeItems(index, raw.secondaryProblems, 4),
    capabilities: normalizeItems(index, raw.capabilities, 10),
    targetAudience: normalizeFact(index, raw.targetAudience),
    businessModel: normalizeFact(index, raw.businessModel),
    pricing: normalizeFact(index, raw.pricing),
    currentPositioning: normalizeFact(index, raw.currentPositioning),
    differentiators: normalizeItems(index, raw.differentiators, 5),
    callsToAction: raw.callsToAction
      .filter((cta) => cta.label.trim() !== "")
      .slice(0, 4)
      .map((cta) => {
        const sources = validSourceKeys(index, cta.sources);
        const evidence = cta.evidence.trim();
        const verified =
          verifyEvidence(index, cta.label, sources) || (evidence !== "" && verifyEvidence(index, evidence, sources));
        return {
          label: clip(cta.label, 200),
          purpose: clip(cta.purpose, 400),
          evidence: evidence !== "" && verifyEvidence(index, evidence, sources) ? clip(evidence, 600) : null,
          sources,
          verified,
        };
      }),
    messagingWeaknesses: raw.messagingWeaknesses
      .filter((weakness) => weakness.issue.trim() !== "")
      .slice(0, 4)
      .map((weakness) => {
        const sources = validSourceKeys(index, weakness.sources);
        const evidence = weakness.evidence.trim();
        const verified = evidence !== "" && verifyEvidence(index, evidence, sources);
        return {
          issue: clip(weakness.issue, 400),
          explanation: clip(weakness.explanation, 800),
          evidence: verified ? clip(evidence, 600) : null,
          sources,
          verified,
        };
      }),
    missingInformation: cleanList(raw.missingInformation, 6, 400),
    positioningRecommendation: {
      recommendation: clip(raw.positioningRecommendation.recommendation, 800),
      rationale: clip(raw.positioningRecommendation.rationale, 1200),
      howToValidate: clip(raw.positioningRecommendation.howToValidate, 800),
      sources: validSourceKeys(index, raw.positioningRecommendation.sources),
    },
    uncertainties: cleanList(raw.uncertainties, 5, 400),
  };

  const result = productProfileSchema.safeParse(profile);
  if (!result.success) {
    throw new AppError("invalid_output", `Profile failed domain validation: ${result.error.issues[0]?.message}`);
  }
  if (result.data.description.value === null && result.data.productName.value === null) {
    throw new AppError("insufficient_content", "Model could not determine what the product is");
  }
  return result.data;
}

export function normalizeCustomerInsights(raw: CustomerInsightsOutput, sources: ExtractedSource[]): CustomerInsights {
  const index = buildSourceIndex(sources);
  const insights: CustomerInsights = {
    segments: raw.segments
      .filter((segment) => segment.name.trim() !== "")
      .slice(0, 4)
      .map((segment) => ({
        name: clip(segment.name, 200),
        description: clip(segment.description, 600),
        whyTheyFit: clip(segment.whyTheyFit, 1000),
        painPoints: cleanList(segment.painPoints, 3, 300),
        buyingMotivations: cleanList(segment.buyingMotivations, 3, 300),
        // Only quotes we can find on the page survive.
        signals: segment.signals
          .map((signal) => {
            const cited = validSourceKeys(index, signal.sources);
            return { evidence: clip(signal.evidence, 600), sources: cited, verified: verifyEvidence(index, signal.evidence, cited) };
          })
          .filter((signal) => signal.verified)
          .slice(0, 2),
        confidence: segment.confidence,
        howToValidate: clip(segment.howToValidate, 600),
      })),
    assumptions: cleanList(raw.assumptions, 4, 400),
  };

  const result = customerInsightsSchema.safeParse(insights);
  if (!result.success) {
    throw new AppError("invalid_output", `Customer insights failed domain validation: ${result.error.issues[0]?.message}`);
  }
  return result.data;
}

export async function generateProductProfile(
  websiteUrl: string,
  sources: ExtractedSource[],
  deps: GenerateDeps = {},
): Promise<{ profile: ProductProfile; usage: LlmUsage }> {
  const llm = deps.llm ?? generateStructured;
  const { data, usage } = await llm({
    schema: productProfileOutputSchema,
    name: "product_profile",
    messages: productProfileMessages(websiteUrl, sources),
    maxOutputTokens: 8_000,
    temperature: 0.2,
    timeoutMs: 40_000,
    maxAttempts: 2,
    deadline: deps.deadline,
  });
  return { profile: normalizeProductProfile(data, websiteUrl, sources), usage };
}

export async function generateCustomerInsights(
  websiteUrl: string,
  profile: ProductProfile,
  sources: ExtractedSource[],
  deps: GenerateDeps = {},
): Promise<{ customers: CustomerInsights; usage: LlmUsage }> {
  const llm = deps.llm ?? generateStructured;
  const { data, usage } = await llm({
    schema: customerInsightsOutputSchema,
    name: "customer_insights",
    messages: customerInsightsMessages(websiteUrl, profile, sources),
    maxOutputTokens: 6_000,
    temperature: 0.3,
    timeoutMs: 40_000,
    maxAttempts: 2,
    deadline: deps.deadline,
  });
  return { customers: normalizeCustomerInsights(data, sources), usage };
}
