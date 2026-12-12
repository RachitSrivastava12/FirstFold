import type { CustomerInsights, HealthCheck, HealthDimension, ProductProfile, WebsiteAssessment } from "@/lib/intelligence/schema";

/**
 * Consistency checks across the documents of one analysis.
 *
 * The model writes the product profile, health check, fixes and summary in
 * one pass and can contradict itself: e.g. every health dimension "clear"
 * while its own top fix says differentiation is unclear. These rules make the
 * documents agree, always in the cautious direction (a claim of clarity
 * yields to evidence of a problem, never the reverse), and record every
 * adjustment.
 */

export type Adjustment = { rule: string; detail: string };

const STOP = new Set(["this", "that", "with", "from", "your", "their", "they", "them", "what", "which", "about", "into", "more", "less", "than", "have", "will", "would", "could", "should", "page", "pages", "site", "website"]);

function terms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 4 && !STOP.has(word))
      .map((word) => word.replace(/(?:ing|ed|es|s)$/, "")),
  );
}

/** Word-overlap similarity (Jaccard), for spotting the same insight said twice. */
export function similarity(a: string, b: string): number {
  const left = terms(a);
  const right = terms(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const term of left) if (right.has(term)) shared += 1;
  return shared / (left.size + right.size - shared);
}

export function isSameInsight(a: string, b: string, threshold = 0.5): boolean {
  return similarity(a, b) >= threshold;
}

const UNCLEAR = /\b(?:unclear|not clear|isn't clear|is not clear|vague|doesn't (?:explain|say|show|make clear)|does not (?:explain|say|show|make clear)|missing|lacks?|hard to tell|unanswered|stays? unclear|remains? unclear|why (?:they|visitors|someone) should choose)\b/i;

const TOPICS: Array<{ dimension: HealthDimension; pattern: RegExp }> = [
  { dimension: "differentiation", pattern: /\b(?:differentiat\w*|stand(?:s)? out|apart|competitors?|alternatives?|choose (?:it|this|them|\w+) over|why (?:choose|pick|use) (?:it|this|\w+))\b/i },
  { dimension: "audience_clarity", pattern: /\b(?:who (?:it|this|the product) is for|audience|target (?:user|customer)s?)\b/i },
  { dimension: "pricing_clarity", pattern: /\b(?:pric\w*|cost\w*|plans?)\b/i },
  { dimension: "value_proposition", pattern: /\b(?:value proposition|benefit|outcome)\b/i },
  { dimension: "trust_credibility", pattern: /\b(?:proof|trust|credib\w*|testimonials?|case stud\w*)\b/i },
];

/** Dimensions the first-impression summary says are unclear. */
export function dimensionsFlaggedBySummary(summary: string): HealthDimension[] {
  const sentences = summary.match(/[^.!?]+[.!?]?/g) ?? [];
  const flagged = new Set<HealthDimension>();
  for (const sentence of sentences) {
    if (!UNCLEAR.test(sentence)) continue;
    for (const topic of TOPICS) if (topic.pattern.test(sentence)) flagged.add(topic.dimension);
  }
  return [...flagged];
}

export function reconcileWebsite(
  assessment: WebsiteAssessment,
  profile: ProductProfile,
): { assessment: WebsiteAssessment; adjustments: Adjustment[] } {
  const adjustments: Adjustment[] = [];
  const health: HealthCheck[] = assessment.health.map((entry) => ({ ...entry }));
  const set = (dimension: HealthDimension, status: HealthCheck["status"], rule: string, finding?: string) => {
    const entry = health.find((item) => item.dimension === dimension);
    if (!entry || entry.status === status) return;
    adjustments.push({ rule, detail: `${dimension}: ${entry.status} → ${status}` });
    entry.status = status;
    if (finding) {
      entry.finding = finding;
      entry.evidence = null;
      entry.verified = false;
    }
  };

  for (const entry of health) {
    if (entry.status !== "clear") continue;
    // "Clear" is a claim about the page, so it needs a quote we found there.
    if (!entry.verified) set(entry.dimension, "insufficient_evidence", "clear-needs-quote");
  }

  // The site can only articulate a difference if it states one.
  if (!profile.differentiators.some((item) => item.verified)) {
    const entry = health.find((item) => item.dimension === "differentiation");
    if (entry?.status === "clear") set("differentiation", "insufficient_evidence", "differentiation-needs-stated-difference");
  }
  if (profile.pricing.value === null) {
    const entry = health.find((item) => item.dimension === "pricing_clarity");
    if (entry?.status === "clear") set("pricing_clarity", "insufficient_evidence", "pricing-needs-pricing");
  }
  if (profile.callsToAction.length === 0) {
    const entry = health.find((item) => item.dimension === "cta_clarity");
    if (entry?.status === "clear") set("cta_clarity", "insufficient_evidence", "cta-needs-cta");
  }

  // A dimension with a real fix against it can't also be clear.
  for (const fix of assessment.fixes) {
    if (!fix.dimension || fix.priority === "low") continue;
    const entry = health.find((item) => item.dimension === fix.dimension);
    if (entry && entry.status !== "needs_attention") {
      // The finding must explain the new status, so it becomes the fix's observation.
      set(fix.dimension, "needs_attention", "fix-contradicts-health", fix.problem || entry.finding);
    }
  }

  // Nor can a dimension the first impression calls unclear.
  for (const dimension of dimensionsFlaggedBySummary(assessment.firstImpression.summary)) {
    const entry = health.find((item) => item.dimension === dimension);
    if (entry?.status === "clear") set(dimension, "needs_attention", "summary-contradicts-health", assessment.firstImpression.summary);
  }

  // The same insight shouldn't appear twice in the fixes.
  const fixes: WebsiteAssessment["fixes"] = [];
  for (const fix of assessment.fixes) {
    const duplicate = fixes.find((existing) => isSameInsight(`${existing.title} ${existing.problem}`, `${fix.title} ${fix.problem}`));
    if (duplicate) {
      adjustments.push({ rule: "duplicate-fix", detail: fix.title });
      continue;
    }
    fixes.push(fix);
  }

  return { assessment: { ...assessment, health, fixes }, adjustments };
}

/** Product-page sections mustn't repeat the website fixes or each other. */
export function reconcileProfile(
  profile: ProductProfile,
  assessment: WebsiteAssessment,
): { profile: ProductProfile; adjustments: Adjustment[] } {
  const adjustments: Adjustment[] = [];
  const fixText = assessment.fixes.map((fix) => `${fix.title} ${fix.suggestion}`);
  const positioningExperiments = profile.positioningExperiments.filter((experiment) => {
    const repeat = fixText.some((text) => isSameInsight(text, `${experiment.hypothesis} ${experiment.change}`, 0.45));
    if (repeat) adjustments.push({ rule: "experiment-repeats-fix", detail: experiment.change });
    return !repeat;
  });
  const underservedUseCases = profile.underservedUseCases.filter((item) => {
    const repeat = profile.useCases.some((useCase) => isSameInsight(useCase.workflow, item.useCase, 0.6));
    if (repeat) adjustments.push({ rule: "underserved-repeats-use-case", detail: item.useCase });
    return !repeat;
  });
  return { profile: { ...profile, positioningExperiments, underservedUseCases }, adjustments };
}

/** High confidence in a segment requires the website to point at it. */
export function reconcileCustomers(customers: CustomerInsights): { customers: CustomerInsights; adjustments: Adjustment[] } {
  const adjustments: Adjustment[] = [];
  const segments = customers.segments.map((segment) => {
    if (segment.confidence === "high" && !segment.signals.some((signal) => signal.verified)) {
      adjustments.push({ rule: "high-confidence-needs-signal", detail: segment.name });
      return { ...segment, confidence: "medium" as const };
    }
    return segment;
  });
  return { customers: { ...customers, segments }, adjustments };
}
