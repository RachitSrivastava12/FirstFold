import { toCsv } from "@/lib/csv";
import { CONFIDENCE_TEXT, FIT_TEXT, INTENT_TEXT, LABEL_TEXT, REJECTION_LABELS, TRACK_LABELS, type Opportunity, type RejectedCandidate } from "@/lib/intelligence/opportunities";

/**
 * CSV exports of research results. Only public facts and our labels: no
 * source bodies. Contact details are limited to a route the organisation
 * publishes on its own site and profile links the prospect publishes
 * themselves.
 */

export function opportunitiesCsv(items: Opportunity[]): string {
  return toCsv([
    ["Track", "Label", "Who", "Kind", "Basis", "What they do", "Website", "Profiles", "People named on their site", "Relationship", "Summary", "Quote", "Source URL", "Author", "Published", "Fit", "Fit rationale", "Evidence confidence", "Confidence reasons", "Matched capabilities", "Demand signal", "Buying intent", "Intent rationale", "Published contact route", "Recommended action", "All uncertainties"],
    ...items.map((item) => [
      TRACK_LABELS[item.track],
      LABEL_TEXT[item.label],
      item.subject.name,
      item.subject.kind,
      item.prospect ? (item.prospect.basis === "active_demand" ? "asked in their own words" : "fits the buyer (no request)") : "",
      item.prospect?.description ?? "",
      item.prospect?.website ?? "",
      (item.prospect?.profiles ?? []).map((profile) => profile.url).join(" "),
      (item.prospect?.people ?? []).map((person) => `${person.role ? `${person.name} (${person.role})` : person.name} <${person.sourceUrl}>`).join("; ") || (item.account?.decisionMakerRole ? `None named; approach: ${item.account.decisionMakerRole}` : ""),
      item.relationship,
      item.summary,
      item.evidence[0].excerpt,
      item.evidence[0].url,
      item.evidence[0].author ?? "",
      item.evidence[0].publishedAt?.slice(0, 10) ?? "unknown",
      item.assessment ? FIT_TEXT[item.assessment.fit.level] : item.compatibility === "direct" ? "Direct fit" : "Partial fit",
      item.assessment?.fit.explanation ?? item.fitExplanation,
      item.assessment ? CONFIDENCE_TEXT[item.assessment.confidence.level] : "Not assessed in saved result",
      item.assessment?.confidence.reasons.join("; ") ?? "",
      item.matchedCapabilities.join("; "),
      item.demand?.signal ?? "",
      item.assessment ? INTENT_TEXT[item.assessment.intent.level] : item.demand ? (item.demand.buyingIntent === "stated" ? "Stated by the author" : "Not stated") : "Not stated",
      item.assessment?.intent.explanation ?? "",
      item.account?.contactRoute?.value ?? "",
      item.action.summary,
      [...item.uncertainties, ...item.limitations].join("; "),
    ]),
  ]);
}

export function rejectionsCsv(items: RejectedCandidate[]): string {
  return toCsv([
    ["URL", "Title", "Provider", "Track", "Reason", "Detail"],
    ...items.map((item) => [item.url, item.title ?? "", item.provider, TRACK_LABELS[item.track], REJECTION_LABELS[item.reason], item.detail ?? ""]),
  ]);
}
