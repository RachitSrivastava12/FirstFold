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
import { isHeroReliable, type Hero } from "@/lib/intelligence/hero";
import { AppError } from "@/lib/server/app-error";
import { ClaimLedger } from "@/lib/server/intelligence/claims";
import { reconcileCustomers, reconcileProfile, reconcileWebsite, type Adjustment } from "@/lib/server/intelligence/consistency";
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

/** What the server changed in the model's output, and why. Logged, never shown as content. */
export type QualityReport = { adjustments: Adjustment[]; claimInterventions: number };

/** True when `text` appears on one of the cited pages (no minimum length, for prices like "$0"). */
function appearsIn(index: SourceIndex, text: string, cited: string[]): boolean {
  const needle = normalizeForMatch(text);
  if (!needle) return false;
  const keys = cited.length > 0 ? cited : [...index.keys];
  return keys.some((key) => (index.text.get(key) ?? "").includes(needle));
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

type RawFact = ProductProfileOutput["productName"];
type RawItem = ProductProfileOutput["capabilities"][number];

function normalizeFact(index: SourceIndex, raw: RawFact, ledger?: ClaimLedger, field = "fact"): Fact {
  const sources = validSourceKeys(index, raw.sources);
  const value = ledger ? ledger.text(field, raw.value) : raw.value.trim();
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

function normalizeItems(index: SourceIndex, raw: RawItem[], max: number, ledger?: ClaimLedger, field = "items"): Item[] {
  return raw
    .map((item, position) => ({ ...item, value: ledger ? ledger.text(`${field}[${position}]`, item.value) : item.value }))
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
  ledger: ClaimLedger = new ClaimLedger(),
): ProductProfile {
  const index = buildSourceIndex(sources);
  const quote = (evidence: string, rawSources: string[]) => {
    const cited = validSourceKeys(index, rawSources);
    const text = evidence.trim();
    const verified = text !== "" && verifyEvidence(index, text, cited);
    return { evidence: verified ? clip(text, 600) : null, sources: cited, verified };
  };
  const pricingKeys = sources.filter((source) => source.pageType === "pricing" || source.pageType === "homepage").map((source) => source.key);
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
    currentPositioning: normalizeFact(index, raw.currentPositioning, ledger, "currentPositioning"),
    differentiators: normalizeItems(index, raw.differentiators, 5, ledger, "differentiators"),
    // Claims about performance or scale are only ever shown as the company's claims, and only with a quote.
    companyClaims: raw.companyClaims
      .filter((claim) => claim.claim.trim() !== "")
      .map((claim) => ({ claim: clip(claim.claim, 400), kind: claim.kind, ...quote(claim.evidence, claim.sources) }))
      .filter((claim) => claim.verified)
      .slice(0, 5),
    useCases: raw.useCases
      .map((useCase, position) => ({
        workflow: clip(useCase.workflow, 300),
        who: clip(useCase.who, 200),
        capabilities: cleanList(useCase.capabilities, 3, 120),
        outcome: clip(ledger.text(`useCases[${position}].outcome`, useCase.outcome), 400),
        ...quote(useCase.evidence, useCase.sources),
        basis: useCase.basis,
      }))
      .filter((useCase) => useCase.workflow !== "")
      .map((useCase) => ({ ...useCase, basis: useCase.basis === "observed" && !useCase.verified ? ("inferred" as const) : useCase.basis }))
      .slice(0, 5),
    adoptionDrivers: normalizeItems(index, raw.adoptionDrivers, 4, ledger, "adoptionDrivers"),
    monetisationFeatures: raw.monetisationFeatures
      .filter((item) => item.feature.trim() !== "")
      .map((item, position) => ({
        feature: clip(item.feature, 200),
        whyPay: clip(ledger.text(`monetisationFeatures[${position}].whyPay`, item.whyPay), 400),
        onPaidPlan: item.onPaidPlan,
        ...quote(item.evidence, item.sources),
      }))
      // "On a paid plan" is a fact about the pricing page; without a quote it's unclear.
      .map((item) => ({ ...item, onPaidPlan: item.onPaidPlan !== "unclear" && !item.verified ? ("unclear" as const) : item.onPaidPlan }))
      .slice(0, 4),
    underservedUseCases: raw.underservedUseCases
      .filter((item) => item.useCase.trim() !== "")
      .map((item, position) => ({
        useCase: clip(item.useCase, 300),
        why: clip(ledger.text(`underservedUseCases[${position}].why`, item.why), 500),
        audience: clip(item.audience, 200),
        howToValidate: clip(item.howToValidate, 400),
        sources: validSourceKeys(index, item.sources),
      }))
      .filter((item) => item.why !== "")
      .slice(0, 3),
    positioningExperiments: raw.positioningExperiments
      .map((item, position) => ({
        hypothesis: clip(ledger.text(`positioningExperiments[${position}].hypothesis`, item.hypothesis), 400),
        change: clip(ledger.text(`positioningExperiments[${position}].change`, item.change), 500),
        where: clip(item.where, 160),
        audience: clip(item.audience, 200),
        howToTest: clip(item.howToTest, 500),
        successSignal: clip(ledger.text(`positioningExperiments[${position}].successSignal`, item.successSignal), 300),
        sources: validSourceKeys(index, item.sources),
      }))
      .filter((item) => item.hypothesis !== "" && item.change !== "")
      .slice(0, 3),
    // A plan is shown only if its name and price are on the page; highlights only if found too.
    pricingPlans: raw.pricingPlans
      .map((plan) => {
        const cited = validSourceKeys(index, plan.sources).filter((key) => pricingKeys.includes(key));
        const name = plan.name.trim();
        const price = plan.price.trim();
        const period = plan.period.trim();
        return {
          name: clip(name, 80),
          price: price ? clip(price, 60) : null,
          period: period && appearsIn(index, period, cited) ? clip(period, 60) : null,
          highlights: cleanList(plan.highlights, 4, 120).filter((item) => appearsIn(index, item, cited)),
          sources: cited,
          ok: name !== "" && cited.length > 0 && appearsIn(index, name, cited) && (price === "" || appearsIn(index, price, cited)),
        };
      })
      .filter((plan) => plan.ok)
      .map(({ ok: _ok, ...plan }) => {
        void _ok;
        return plan;
      })
      .slice(0, 8),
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
    positioningRecommendation: null,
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

export function normalizeCustomerInsights(
  raw: CustomerInsightsOutput,
  sources: ExtractedSource[],
  ledger: ClaimLedger = new ClaimLedger(),
): CustomerInsights {
  const index = buildSourceIndex(sources);
  const insights: CustomerInsights = {
    segments: raw.segments
      .filter((segment) => segment.name.trim() !== "")
      .slice(0, 4)
      .map((segment) => ({
        name: clip(segment.name, 200),
        description: clip(segment.description, 600),
        whyTheyFit: clip(ledger.text("segment.whyTheyFit", segment.whyTheyFit) || segment.description, 1000),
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

  const result = customerInsightsSchema.safeParse(reconcileCustomers(insights).customers);
  if (!result.success) {
    throw new AppError("invalid_output", `Customer insights failed domain validation: ${result.error.issues[0]?.message}`);
  }
  return result.data;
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
  ledger: ClaimLedger,
  field: string,
): MessagingRewrite {
  const proposed = ledger.text(`${field}.proposed`, raw.proposed.trim().replace(/^["“]|["”]$/g, ""));
  const rationale = clip(ledger.text(`${field}.rationale`, raw.rationale), 600);
  // Without the current copy there's nothing to compare against.
  if (!current) return { current: null, verdict: "insufficient_evidence", proposed: null, rationale: "" };
  if (raw.verdict === "revise" && proposed !== "" && !sameText(proposed, current.text)) {
    return { current, verdict: "revise", proposed: clip(proposed, maxProposed), rationale };
  }
  return { current, verdict: "keep", proposed: null, rationale: raw.verdict === "keep" ? rationale : "" };
}

/** The hero lines we trust enough to compare suggestions against. */
function heroCopy(hero: Hero | null | undefined) {
  if (!isHeroReliable(hero)) return { headline: null, subheadline: null, primaryCta: null };
  const line = (text: string | null) => (text ? { text, sources: ["S1"] } : null);
  return { headline: line(hero.headline), subheadline: line(hero.supporting), primaryCta: line(hero.primaryCta) };
}

/**
 * Turns the model's website review into something we're willing to show:
 * quotes are verified, every health dimension appears exactly once,
 * unsupported claims are removed, duplicate fixes are dropped, fixes are
 * ordered by priority, and the review is reconciled with the product profile.
 */
export function normalizeWebsiteAssessment(
  raw: WebsiteAssessmentOutput,
  profile: ProductProfile,
  sources: ExtractedSource[],
  ledger: ClaimLedger = new ClaimLedger(),
): { assessment: WebsiteAssessment; adjustments: Adjustment[] } {
  const index = buildSourceIndex(sources);
  const hero = sources.find((source) => source.pageType === "homepage")?.hero ?? null;
  const current = heroCopy(hero);

  const health = HEALTH_DIMENSIONS.map((dimension): HealthCheck => {
    const entry = raw.health.find((item) => item.dimension === dimension);
    const finding = entry ? ledger.text(`health.${dimension}`, entry.finding, { cta: true }) : "";
    if (!entry || finding === "") {
      return { dimension, status: "insufficient_evidence", finding: "", evidence: null, sources: [], verified: false };
    }
    let status = entry.status;
    // "Not applicable" only makes sense for pricing.
    if (status === "not_applicable" && (dimension !== "pricing_clarity" || !verifyEvidence(index, entry.evidence, entry.sources) || !/\b(?:not sold|no paid product|no commercial offering)\b/i.test(entry.evidence))) status = "insufficient_evidence";
    const pricingUnknown = dimension === "pricing_clarity" && entry.status === "not_applicable" && status === "insufficient_evidence";
    return { dimension, status, finding: pricingUnknown ? sources.some((source) => source.pageType === "pricing") ? "Pricing was not found on the pricing page read." : "A pricing page was not assessed." : clip(finding, 600), ...quoted(index, entry.evidence, entry.sources) };
  });

  const strengths = raw.strengths
    .map((item, position) => ({
      title: clip(item.title, 200),
      dimension: item.dimension,
      whyItMatters: clip(ledger.text(`strengths[${position}]`, item.whyItMatters, { cta: true }), 600),
      ...quoted(index, item.evidence, item.sources),
    }))
    // A strength is a claim about the site, so it must be backed by a quote we found.
    .filter((item) => item.title !== "" && item.verified)
    .slice(0, 3);

  const fixes: WebsiteAssessment["fixes"] = [];
  raw.fixes.forEach((item, position) => {
    const field = `fixes[${position}]`;
    const suggestion = ledger.text(`${field}.suggestion`, item.suggestion);
    if (item.title.trim() === "" || suggestion === "") return;
    if (fixes.some((existing) => sameText(existing.title, item.title))) return;
    fixes.push({
      title: clip(ledger.text(`${field}.title`, item.title), 200) || clip(item.title, 200),
      priority: item.priority,
      dimension: item.dimension,
      location: clip(item.location, 160),
      problem: clip(ledger.text(`${field}.problem`, item.problem, { cta: true }), 600),
      whyItMatters: clip(ledger.text(`${field}.whyItMatters`, item.whyItMatters), 600),
      suggestion: clip(suggestion, 800),
      howToValidate: clip(item.howToValidate, 600),
      ...quoted(index, item.evidence, item.sources),
    });
  });
  // Stable sort: the model's order is kept within a priority.
  fixes.sort((a, b) => FIX_PRIORITIES.indexOf(a.priority) - FIX_PRIORITIES.indexOf(b.priority));

  const draft: WebsiteAssessment = {
    firstImpression: {
      headline: current.headline,
      subheadline: current.subheadline,
      primaryCta: current.primaryCta,
      summary: clip(ledger.text("firstImpression.summary", raw.firstImpression.summary, { cta: true }), 800),
    },
    health,
    strengths,
    fixes: fixes.slice(0, 5),
    messaging: {
      headline: rewrite(raw.messaging.headline, current.headline, 140, ledger, "messaging.headline"),
      subheadline: rewrite(raw.messaging.subheadline, current.subheadline, 280, ledger, "messaging.subheadline"),
      primaryCta: rewrite(raw.messaging.primaryCta, current.primaryCta, 40, ledger, "messaging.primaryCta"),
    },
  };

  const { assessment, adjustments } = reconcileWebsite(draft, profile);
  const result = websiteAssessmentSchema.safeParse(assessment);
  if (!result.success) {
    throw new AppError("invalid_output", `Website assessment failed domain validation: ${result.error.issues[0]?.message}`);
  }
  return { assessment: result.data, adjustments };
}

/**
 * Stage 2: one structured call returns both the product profile and the
 * website review, so the extra analysis costs no extra request.
 */
export async function generateProductUnderstanding(
  websiteUrl: string,
  sources: ExtractedSource[],
  deps: GenerateDeps = {},
): Promise<{ profile: ProductProfile; website: WebsiteAssessment; usage: LlmUsage; quality: QualityReport }> {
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
  const ledger = new ClaimLedger();
  const draftProfile = normalizeProductProfile(data.profile, websiteUrl, sources, ledger);
  const { assessment, adjustments } = normalizeWebsiteAssessment(data.website, draftProfile, sources, ledger);
  const reconciled = reconcileProfile(draftProfile, assessment);
  return {
    profile: reconciled.profile,
    website: assessment,
    usage,
    quality: { adjustments: [...adjustments, ...reconciled.adjustments], claimInterventions: ledger.count },
  };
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
