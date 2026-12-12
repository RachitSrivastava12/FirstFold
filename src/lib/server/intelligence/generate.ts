import {
  customerInsightsOutputSchema,
  customerInsightsSchema,
  FIX_PRIORITIES,
  HEALTH_DIMENSIONS,
  productProfileSchema,
  productUnderstandingOutputSchema,
  websiteAssessmentSchema,
  type CustomerInsights,
  type CustomerInsightsOutput,
  type Fact,
  type HealthCheck,
  type Item,
  type LlmUsage,
  type MessagingRewrite,
  type ProductProfile,
  type ProductProfileOutput,
  type WebsiteAssessment,
  type WebsiteAssessmentOutput,
} from "@/lib/intelligence/schema";
import { AppError } from "@/lib/server/app-error";
import type { ExtractedSource } from "@/lib/server/extraction/website";
import {
  buildSourceIndex,
  normalizeForMatch,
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

/** Mentions of free access describe why people try a product, never why they pay for it. */
const FREE_ACCESS =
  /\b(?:free\s+(?:tier|plan|trial|version|access|account|forever|usage|credits?|option|start)|freemium|no[- ]cost|at no charge|free of charge|for free|start(?:s|ing)? free)\b|\$0(?![.,]?\d)/i;

export function separateMotivations(adoption: string[], purchase: string[]) {
  const misplaced = purchase.filter((item) => FREE_ACCESS.test(item));
  return {
    adoptionDrivers: cleanList([...adoption, ...misplaced], 3, 300),
    purchaseTriggers: cleanList(
      purchase.filter((item) => !FREE_ACCESS.test(item)),
      3,
      300,
    ),
  };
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
    // Website critique moved to the website assessment in schema version 2.
    messagingWeaknesses: [],
    missingInformation: cleanList(raw.missingInformation, 5, 400),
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
        buyingMotivations: [],
        ...separateMotivations(segment.adoptionDrivers, segment.purchaseTriggers),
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

/** Verbatim copy survives only if we can find it on the cited page. */
function verbatim(index: SourceIndex, raw: { text: string; sources: string[] }, max: number) {
  const text = raw.text.trim().replace(/\s+/g, " ");
  if (text === "" || text.length > max) return null;
  const sources = validSourceKeys(index, raw.sources);
  return verifyEvidence(index, text, sources) ? { text, sources } : null;
}

function quoted(index: SourceIndex, evidence: string, rawSources: string[]) {
  const sources = validSourceKeys(index, rawSources);
  const quote = evidence.trim();
  const verified = quote !== "" && verifyEvidence(index, quote, sources);
  return { evidence: verified ? clip(quote, 600) : null, sources, verified };
}

function sameText(a: string, b: string) {
  return normalizeForMatch(a).replace(/[^\p{L}\p{N} ]/gu, "") === normalizeForMatch(b).replace(/[^\p{L}\p{N} ]/gu, "");
}

function rewrite(
  raw: WebsiteAssessmentOutput["messaging"]["headline"],
  current: { text: string; sources: string[] } | null,
  maxProposed: number,
): MessagingRewrite {
  const proposed = raw.proposed.trim().replace(/^["“]|["”]$/g, "");
  const rationale = clip(raw.rationale, 600);
  // Without the current copy there's nothing to compare against.
  if (!current) return { current: null, verdict: "insufficient_evidence", proposed: null, rationale };
  if (raw.verdict === "revise" && proposed !== "" && !sameText(proposed, current.text)) {
    return { current, verdict: "revise", proposed: clip(proposed, maxProposed), rationale };
  }
  return { current, verdict: "keep", proposed: null, rationale: raw.verdict === "keep" ? rationale : "" };
}

/**
 * Turns the model's website review into something we're willing to show:
 * quotes are verified, every health dimension appears exactly once, findings
 * that contradict the verified profile are downgraded, duplicate fixes are
 * dropped and fixes are ordered by priority.
 */
export function normalizeWebsiteAssessment(
  raw: WebsiteAssessmentOutput,
  profile: ProductProfile,
  sources: ExtractedSource[],
): WebsiteAssessment {
  const index = buildSourceIndex(sources);
  const firstImpression = {
    headline: verbatim(index, raw.firstImpression.headline, 300),
    subheadline: verbatim(index, raw.firstImpression.subheadline, 600),
    primaryCta: verbatim(index, raw.firstImpression.primaryCta, 80),
    summary: clip(raw.firstImpression.summary, 800),
  };

  const health = HEALTH_DIMENSIONS.map((dimension): HealthCheck => {
    const entry = raw.health.find((item) => item.dimension === dimension);
    if (!entry || entry.finding.trim() === "") {
      return { dimension, status: "insufficient_evidence", finding: "", evidence: null, sources: [], verified: false };
    }
    let status = entry.status;
    // "Not applicable" only makes sense for pricing.
    if (status === "not_applicable" && dimension !== "pricing_clarity") status = "insufficient_evidence";
    // Can't call pricing or calls to action clear when we found none.
    if (status === "clear" && dimension === "pricing_clarity" && profile.pricing.value === null) status = "insufficient_evidence";
    if (status === "clear" && dimension === "cta_clarity" && profile.callsToAction.length === 0) status = "insufficient_evidence";
    return { dimension, status, finding: clip(entry.finding, 600), ...quoted(index, entry.evidence, entry.sources) };
  });

  const strengths = raw.strengths
    .filter((item) => item.title.trim() !== "")
    .map((item) => ({ title: clip(item.title, 200), whyItMatters: clip(item.whyItMatters, 600), ...quoted(index, item.evidence, item.sources) }))
    // A strength is a claim about the site, so it must be backed by a quote we found.
    .filter((item) => item.verified)
    .slice(0, 3);

  const fixes: WebsiteAssessment["fixes"] = [];
  for (const item of raw.fixes) {
    if (item.title.trim() === "" || item.suggestion.trim() === "") continue;
    if (fixes.some((existing) => sameText(existing.title, item.title))) continue;
    fixes.push({
      title: clip(item.title, 200),
      priority: item.priority,
      problem: clip(item.problem, 600),
      whyItMatters: clip(item.whyItMatters, 600),
      suggestion: clip(item.suggestion, 800),
      howToValidate: clip(item.howToValidate, 600),
      ...quoted(index, item.evidence, item.sources),
    });
  }
  // Stable sort: the model's order is kept within a priority.
  fixes.sort((a, b) => FIX_PRIORITIES.indexOf(a.priority) - FIX_PRIORITIES.indexOf(b.priority));

  const assessment: WebsiteAssessment = {
    firstImpression,
    health,
    strengths,
    fixes: fixes.slice(0, 5),
    messaging: {
      headline: rewrite(raw.messaging.headline, firstImpression.headline, 140),
      subheadline: rewrite(raw.messaging.subheadline, firstImpression.subheadline, 280),
      primaryCta: rewrite(raw.messaging.primaryCta, firstImpression.primaryCta, 40),
    },
  };

  const result = websiteAssessmentSchema.safeParse(assessment);
  if (!result.success) {
    throw new AppError("invalid_output", `Website assessment failed domain validation: ${result.error.issues[0]?.message}`);
  }
  return result.data;
}

/**
 * Stage 2: one structured call returns both the product profile and the
 * website review, so the extra analysis costs no extra request.
 */
export async function generateProductUnderstanding(
  websiteUrl: string,
  sources: ExtractedSource[],
  deps: GenerateDeps = {},
): Promise<{ profile: ProductProfile; website: WebsiteAssessment; usage: LlmUsage }> {
  const llm = deps.llm ?? generateStructured;
  const { data, usage } = await llm({
    schema: productUnderstandingOutputSchema,
    name: "product_understanding",
    messages: productProfileMessages(websiteUrl, sources),
    maxOutputTokens: 16_000,
    temperature: 0.2,
    timeoutMs: 45_000,
    maxAttempts: 2,
    deadline: deps.deadline,
  });
  const profile = normalizeProductProfile(data.profile, websiteUrl, sources);
  return { profile, website: normalizeWebsiteAssessment(data.website, profile, sources), usage };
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
