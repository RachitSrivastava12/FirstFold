import { ChevronDown, CircleCheck, FlaskConical, Info, MapPin } from "lucide-react";
import { EvidenceToggle, type SourceMap } from "@/components/analysis/evidence";
import { Label, SectionTitle } from "@/components/workspace/section-title";
import type { FixPriority, WebsiteAssessment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

const PRIORITY: Record<FixPriority, { label: string; bars: number; tone: string }> = {
  high: { label: "High", bars: 3, tone: "bg-coral" },
  medium: { label: "Medium", bars: 2, tone: "bg-ink" },
  low: { label: "Low", bars: 1, tone: "bg-faint" },
};

function PriorityMark({ priority }: { priority: FixPriority }) {
  const info = PRIORITY[priority];
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">
      <span aria-hidden="true" className="flex items-end gap-[2px]">
        {[1, 2, 3].map((bar) => (
          <span
            key={bar}
            className={cn("w-[3px] rounded-full", bar <= info.bars ? info.tone : "bg-sand-deep")}
            style={{ height: `${4 + bar * 3}px` }}
          />
        ))}
      </span>
      {info.label} priority
    </span>
  );
}

/** Section D: the prioritised fixes. Compact by default; each one expands to its reasoning. */
export function FixList({ fixes, sources }: { fixes: WebsiteAssessment["fixes"]; sources: SourceMap }) {
  return (
    <section aria-labelledby="fixes-title" className="min-w-0">
      <SectionTitle id="fixes-title" description="Most important first. Each separates what we observed from the change worth testing.">
        What to change first
      </SectionTitle>

      <details className="group/how mt-3 text-sm">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          <Info aria-hidden="true" className="size-3.5" />
          How we prioritise
          <ChevronDown aria-hidden="true" className="size-3.5 transition-transform group-open/how:rotate-180" />
        </summary>
        <dl className="mt-2 grid gap-1.5 rounded-xl bg-sand/50 px-4 py-3 text-muted">
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 font-semibold text-ink">High</dt>
            <dd>A visitor could miss what you do, who it&apos;s for, or why it beats the alternative.</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 font-semibold text-ink">Medium</dt>
            <dd>An interested visitor lacks something they need to act: proof, pricing or a clear next step.</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 font-semibold text-ink">Low</dt>
            <dd>A refinement that helps once the basics are clear.</dd>
          </div>
        </dl>
      </details>

      {fixes.length === 0 ? (
        <p className="mt-4 flex items-start gap-3 rounded-[1.25rem] border border-sand-deep/80 bg-white px-5 py-4 leading-relaxed shadow-tile">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-leaf" />
          Nothing on the pages we read clearly needs changing, so we&apos;re not inventing fixes. The rows above show
          where evidence was thin.
        </p>
      ) : (
        <ol className="mt-4 overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile">
          {fixes.map((fix, index) => (
            <li key={fix.title} className="border-t border-sand-deep/60 first:border-t-0">
              <details id={`fix-${index + 1}`} open={index === 0} className="group/fix">
                <summary className="flex cursor-pointer list-none gap-4 px-4 py-4 transition-colors hover:bg-cream/70 sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold",
                      index === 0 ? "bg-sun text-ink" : "bg-sand text-ink",
                    )}
                  >
                    {index + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <PriorityMark priority={fix.priority} />
                      {fix.location ? (
                        <span className="inline-flex items-center gap-1 text-xs text-muted">
                          <MapPin aria-hidden="true" className="size-3" />
                          <span className="sr-only">Where: </span>
                          {fix.location}
                        </span>
                      ) : null}
                    </span>
                    <span className="font-semibold leading-snug text-pretty">{fix.title}</span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-muted transition-transform group-open/fix:rotate-180"
                  />
                </summary>

                <div className="flex flex-col gap-4 px-4 pb-5 sm:pr-5 sm:pl-[4.25rem]">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-3">
                      {fix.problem ? (
                        <div>
                          <Label>Observed</Label>
                          <p className="mt-1.5 text-sm leading-relaxed text-pretty">{fix.problem}</p>
                        </div>
                      ) : null}
                      {fix.whyItMatters ? (
                        <div>
                          <Label>Why it matters</Label>
                          <p className="mt-1.5 text-sm leading-relaxed text-muted text-pretty">{fix.whyItMatters}</p>
                        </div>
                      ) : null}
                    </div>
                    <div className="border-l-2 border-sun pl-3.5">
                      <Label className="text-ink">Change to test</Label>
                      <p className="mt-1.5 text-sm leading-relaxed font-medium text-pretty">{fix.suggestion}</p>
                    </div>
                  </div>
                  <EvidenceToggle evidence={fix.evidence} keys={fix.sources} sources={sources} label="What we saw" />
                  {fix.howToValidate ? (
                    <p className="flex gap-2.5 rounded-xl bg-cream px-3.5 py-2.5 text-sm leading-relaxed">
                      <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-scribble" />
                      <span>
                        <span className="font-semibold">How to validate: </span>
                        {fix.howToValidate}
                      </span>
                    </p>
                  ) : null}
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Section C: what already works, kept short so it supports rather than competes with the fixes. */
export function Strengths({ strengths, sources }: { strengths: WebsiteAssessment["strengths"]; sources: SourceMap }) {
  return (
    <section aria-labelledby="working-title" className="min-w-0">
      <SectionTitle id="working-title">What&apos;s working</SectionTitle>
      {strengths.length === 0 ? (
        <p className="mt-4 text-sm leading-relaxed text-muted">
          We couldn&apos;t back any strengths with quotes from the pages we read, so we&apos;re not listing any.
        </p>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-sand-deep/60 rounded-[1.25rem] bg-leaf-soft/45 px-5">
          {strengths.map((strength) => (
            <li key={strength.title} className="flex gap-3 py-3.5">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-leaf" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="font-semibold leading-snug">{strength.title}</p>
                {strength.whyItMatters ? <p className="line-clamp-2 text-sm leading-relaxed text-muted">{strength.whyItMatters}</p> : null}
                <EvidenceToggle evidence={strength.evidence} keys={strength.sources} sources={sources} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
