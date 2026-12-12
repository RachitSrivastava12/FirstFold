import type { HomepageView, SourceView } from "@/lib/analysis/types";
import type { WebsiteAssessment } from "@/lib/intelligence/schema";

export function readableText(value: string | null | undefined): boolean {
  return Boolean(value && (value.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3 && !/^[\s'"“”‘’.,;:!?-]+$/u.test(value));
}

export function readableEvidence(value: string | null | undefined): boolean {
  if (!readableText(value)) return false;
  const text = value!.trim();
  if ((text.match(/[“]/gu)?.length ?? 0) !== (text.match(/[”]/gu)?.length ?? 0)) return false;
  if ((text.match(/"/gu)?.length ?? 0) % 2 !== 0) return false;
  return true;
}

/** Corrects a text-node boundary lost in extraction without rewriting copy. */
export function normalizeHeroSpacing(value: string): string {
  return value.replace(/(?<=\p{Ll}[.!?])(?=\p{Lu})/gu, " ").replace(/\s+/g, " ").trim();
}

/** Repairs display of old saved reviews; no provider call or data mutation. */
export function presentWebsite(assessment: WebsiteAssessment, homepage: HomepageView | null, sources: SourceView[]): WebsiteAssessment {
  const hero = homepage?.hero;
  const rawHeadline = hero?.headline ?? assessment.firstImpression.headline?.text ?? homepage?.firstHeading ?? null;
  const headline = rawHeadline ? normalizeHeroSpacing(rawHeadline) : null;
  const canonical = headline && readableText(headline) ? { text: headline, sources: ["S1"] } : null;
  const pricingAssessed = sources.some((source) => source.pageType === "pricing");
  return {
    ...assessment,
    firstImpression: { ...assessment.firstImpression, headline: canonical },
    messaging: {
      ...assessment.messaging,
      headline: { ...assessment.messaging.headline, current: canonical },
    },
    fixes: assessment.fixes.map((fix) => ({
      ...fix,
      problem: readableText(fix.problem) ? fix.problem : "The saved analysis did not preserve a readable observation for this recommendation.",
      evidence: readableEvidence(fix.evidence) ? fix.evidence : null,
      verified: fix.verified && readableEvidence(fix.evidence),
    })),
    health: assessment.health.map((item) => {
      const invalidPricing = item.dimension === "pricing_clarity" && item.status === "not_applicable" && !(
        item.verified && readableEvidence(item.evidence) && /\b(?:not sold|no paid product|no commercial offering)\b/i.test(item.evidence ?? "")
      );
      return {
        ...item,
        status: invalidPricing ? "insufficient_evidence" as const : item.status,
        finding: invalidPricing ? pricingAssessed ? "Pricing was not found on the pricing page read." : "A pricing page was not assessed." : !item.finding.trim() ? "" : readableText(item.finding) ? item.finding : "The saved analysis did not preserve a readable finding.",
        evidence: readableEvidence(item.evidence) ? item.evidence : null,
        verified: item.verified && readableEvidence(item.evidence),
      };
    }),
  };
}
