import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleMinus, Quote, type LucideIcon } from "lucide-react";
import { EvidenceQuote, SourceChips, type SourceMap } from "@/components/analysis/evidence";
import { SectionTitle } from "@/components/workspace/section-title";
import type { HealthCheck as HealthEntry, HealthDimension, HealthStatus, WebsiteAssessment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

export const DIMENSION_LABEL: Record<HealthDimension, string> = {
  messaging_clarity: "Messaging clarity",
  audience_clarity: "Audience clarity",
  value_proposition: "Value proposition",
  differentiation: "Differentiation",
  cta_clarity: "Call to action",
  trust_credibility: "Trust and credibility",
  pricing_clarity: "Pricing clarity",
};

export const STATUS: Record<HealthStatus, { label: string; icon: LucideIcon; tone: string }> = {
  clear: { label: "Clear", icon: CircleCheck, tone: "text-leaf" },
  needs_attention: { label: "Needs attention", icon: CircleAlert, tone: "text-coral" },
  insufficient_evidence: { label: "Not enough evidence", icon: CircleDashed, tone: "text-faint" },
  not_applicable: { label: "Not applicable", icon: CircleMinus, tone: "text-faint" },
};

const ORDER: HealthStatus[] = ["needs_attention", "insufficient_evidence", "clear", "not_applicable"];

/** Counts per status, in a fixed order, skipping zeroes. Words, not a score. */
export function healthSummary(health: WebsiteAssessment["health"]): string {
  return (["clear", "needs_attention", "insufficient_evidence"] as HealthStatus[])
    .map((status) => {
      const count = health.filter((item) => item.status === status).length;
      if (count === 0) return null;
      if (status === "clear") return `${count} clear`;
      if (status === "needs_attention") return `${count} ${count === 1 ? "needs" : "need"} attention`;
      return `${count} without enough evidence`;
    })
    .filter(Boolean)
    .join(" · ");
}

/**
 * What could stop a visitor: one row per dimension, problems first. A row
 * expands to the quote behind it. Differentiation that reads as clear is
 * labelled as the site's own claim, because competitors weren't researched.
 */
export function HealthCheck({ health, sources }: { health: WebsiteAssessment["health"]; sources: SourceMap }) {
  const rows = [...health].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  return (
    <section aria-labelledby="health-title" className="mt-14">
      <SectionTitle
        id="health-title"
        description="How clearly the pages we read answer what a first-time visitor needs before acting."
        aside={<p className="text-muted">{healthSummary(health)}</p>}
      >
        What could stop a visitor
      </SectionTitle>
      <ul className="mt-5 divide-y divide-sand-deep/60 overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile">
        {rows.map((item) => (
          <HealthRow key={item.dimension} item={item} sources={sources} />
        ))}
      </ul>
    </section>
  );
}

function HealthRow({ item, sources }: { item: HealthEntry; sources: SourceMap }) {
  const status = STATUS[item.status];
  const Icon = status.icon;
  const finding = item.finding || "We couldn't judge this from the pages we read.";
  const note = item.dimension === "differentiation" && item.status === "clear" ? "Stated by your site; not checked against competitors." : null;
  const head = (
    <>
      <span className="flex items-center gap-2.5 sm:w-[13.5rem] sm:shrink-0">
        <Icon aria-hidden="true" className={cn("size-4 shrink-0", status.tone)} />
        <span className="font-semibold">{DIMENSION_LABEL[item.dimension]}</span>
        <span className="sr-only">: {status.label}.</span>
      </span>
      <span className="min-w-0 flex-1 text-sm leading-relaxed text-pretty">
        <span aria-hidden="true" className={cn("mr-2 font-semibold", item.status === "needs_attention" ? "text-coral" : "text-muted")}>
          {status.label}
        </span>
        <span className="text-muted">{finding}</span>
        {note ? <span className="mt-0.5 block text-xs text-faint">{note}</span> : null}
      </span>
    </>
  );

  if (!item.evidence) {
    return (
      <li className="flex flex-col gap-1.5 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
        {head}
        <SourceChips keys={item.sources} sources={sources} className="sm:pl-0" />
      </li>
    );
  }
  return (
    <li>
      <details className="group/row">
        <summary className="flex cursor-pointer list-none flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-cream/60 sm:flex-row sm:items-start sm:gap-4 sm:px-5 [&::-webkit-details-marker]:hidden">
          {head}
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted group-hover/row:text-ink">
            <Quote aria-hidden="true" className="size-3" />
            Evidence
            <ChevronDown aria-hidden="true" className="size-3 transition-transform group-open/row:rotate-180" />
          </span>
        </summary>
        <div className="flex flex-col gap-2 px-4 pb-4 sm:pl-[15.5rem] sm:pr-5">
          <EvidenceQuote text={item.evidence} />
          <SourceChips keys={item.sources} sources={sources} className="pl-3" />
        </div>
      </details>
    </li>
  );
}
