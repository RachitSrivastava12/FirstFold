import { CircleAlert, CircleCheck, CircleDashed, CircleMinus, type LucideIcon } from "lucide-react";
import { EvidenceToggle, type SourceMap } from "@/components/analysis/evidence";
import { SectionTitle } from "@/components/workspace/section-title";
import type { HealthDimension, HealthStatus, WebsiteAssessment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

export const DIMENSION_LABEL: Record<HealthDimension, string> = {
  messaging_clarity: "Messaging clarity",
  audience_clarity: "Audience clarity",
  value_proposition: "Value proposition",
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

/** Counts per status, in a fixed order, skipping zeroes. Words, not a score. */
export function healthSummary(health: WebsiteAssessment["health"]): string {
  const order: HealthStatus[] = ["clear", "needs_attention", "insufficient_evidence"];
  return order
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

/** Section B: a qualitative check across six dimensions, one panel, no scores. */
export function HealthCheck({ health, sources }: { health: WebsiteAssessment["health"]; sources: SourceMap }) {
  return (
    <section aria-labelledby="health-title" className="mt-14">
      <SectionTitle
        id="health-title"
        description="How clearly the pages we read answer what a first-time visitor needs to know."
        aside={<p className="text-muted">{healthSummary(health)}</p>}
      >
        Website health
      </SectionTitle>

      <ul className="mt-5 grid overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile sm:grid-cols-2 lg:grid-cols-3">
        {health.map((item) => {
          const status = STATUS[item.status];
          const Icon = status.icon;
          return (
            <li
              key={item.dimension}
              className="-mt-px -ml-px flex flex-col gap-2 border-t border-l border-sand-deep/60 p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">{DIMENSION_LABEL[item.dimension]}</h3>
                <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold", status.tone)}>
                  <Icon aria-hidden="true" className="size-4" />
                  <span className={cn(item.status !== "needs_attention" && item.status !== "clear" && "text-muted")}>
                    {status.label}
                  </span>
                </span>
              </div>
              <p className="text-sm leading-relaxed text-muted text-pretty">
                {item.finding || "We couldn't judge this from the pages we read."}
              </p>
              <EvidenceToggle evidence={item.evidence} keys={item.sources} sources={sources} className="mt-auto" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
