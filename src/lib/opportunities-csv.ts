import { toCsv } from "@/lib/csv";
import { LABEL_TEXT, REJECTION_LABELS, TRACK_LABELS, type Opportunity, type RejectedCandidate } from "@/lib/intelligence/opportunities";

/**
 * CSV exports of research results. Only public facts and our labels: no
 * source bodies. The only contact detail is a route the organisation itself
 * publishes on its own site (a contact page or a role mailbox).
 */

export function opportunitiesCsv(items: Opportunity[]): string {
  return toCsv([
    ["Track", "Label", "Who", "Kind", "Relationship", "Summary", "Quote", "Source URL", "Author", "Published", "Fit", "Matched capabilities", "Demand signal", "Buying intent", "Published contact route", "Recommended action", "Uncertainty"],
    ...items.map((item) => [
      TRACK_LABELS[item.track],
      LABEL_TEXT[item.label],
      item.subject.name,
      item.subject.kind,
      item.relationship,
      item.summary,
      item.evidence[0].excerpt,
      item.evidence[0].url,
      item.evidence[0].author ?? "",
      item.evidence[0].publishedAt?.slice(0, 10) ?? "unknown",
      item.compatibility === "direct" ? "solves the stated problem" : "partial fit",
      item.matchedCapabilities.join("; "),
      item.demand?.signal ?? "",
      item.demand ? (item.demand.buyingIntent === "stated" ? "stated by the author" : "not stated") : "not applicable",
      item.account?.contactRoute?.value ?? "",
      item.action.summary,
      item.uncertainties[0] ?? "",
    ]),
  ]);
}

export function rejectionsCsv(items: RejectedCandidate[]): string {
  return toCsv([
    ["URL", "Title", "Provider", "Track", "Reason", "Detail"],
    ...items.map((item) => [item.url, item.title ?? "", item.provider, TRACK_LABELS[item.track], REJECTION_LABELS[item.reason], item.detail ?? ""]),
  ]);
}
