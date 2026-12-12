"use client";

import { motion, useReducedMotion } from "motion/react";
import { FlaskConical } from "lucide-react";
import { CustomersDrawing, Tile } from "@/components/landing/hero-illustrations";
import { SectionTitle } from "@/components/analysis/discoveries";
import { EvidenceQuote, SourceChips, type SourceMap } from "@/components/analysis/evidence";
import type { CustomerInsights, CustomerSegment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

const CONFIDENCE: Record<CustomerSegment["confidence"], { label: string; className: string }> = {
  high: { label: "Strong fit", className: "bg-leaf-soft text-ink" },
  medium: { label: "Likely fit", className: "bg-sun-soft text-ink" },
  low: { label: "Worth testing", className: "bg-sand text-ink" },
};

export function CustomerSegments({ customers, sources }: { customers: CustomerInsights; sources: SourceMap }) {
  const reduceMotion = useReducedMotion();

  return (
    <section aria-labelledby="customers-title" className="mt-16 sm:mt-20">
      <SectionTitle
        id="customers-title"
        eyebrow="who might need you"
        aside={
          <p className="flex max-w-xs items-start gap-2 text-sm text-muted">
            <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Hypotheses drawn from your website. Validate them with real conversations before you commit.
          </p>
        }
      >
        Your potential ideal customers
      </SectionTitle>

      <ol className="mt-8 grid gap-4 lg:grid-cols-2">
        {customers.segments.map((segment, index) => {
          const confidence = CONFIDENCE[segment.confidence];
          return (
            <motion.li
              key={segment.name}
              initial={reduceMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: index * 0.08, ease: [0.22, 1, 0.36, 1] }}
              className={cn(
                "flex flex-col gap-4 rounded-[1.5rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-6",
                // The lead segment spans the row; so does a trailing card that would sit alone.
                (index === 0 || (customers.segments.length % 2 === 0 && index === customers.segments.length - 1)) &&
                  "lg:col-span-2",
              )}
            >
              <header className="flex items-start gap-4">
                {index === 0 ? (
                  <Tile size="sm" className="-rotate-6 bg-sun-soft text-ink">
                    <CustomersDrawing />
                  </Tile>
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sand font-display text-lg font-bold"
                  >
                    {index + 1}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", confidence.className)}>
                      {confidence.label}
                    </span>
                    {index === 0 ? <span className="font-hand text-xl font-bold text-scribble">start here</span> : null}
                  </div>
                  <h3 className="mt-1.5 font-display text-xl font-bold leading-snug tracking-tight text-balance sm:text-2xl">
                    {segment.name}
                  </h3>
                  <p className="mt-1 text-muted">{segment.description}</p>
                </div>
              </header>

              <p className="leading-relaxed text-pretty">{segment.whyTheyFit}</p>

              <div className="grid gap-4 sm:grid-cols-2">
                <ListBlock title="What hurts" items={segment.painPoints} />
                <ListBlock title="Why they'd pay" items={segment.buyingMotivations} />
              </div>

              {segment.signals.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted">Signals on your site</p>
                  {segment.signals.map((signal) => (
                    <div key={signal.evidence} className="flex flex-col gap-1.5">
                      <EvidenceQuote text={signal.evidence} />
                      <SourceChips keys={signal.sources} sources={sources} className="pl-3" />
                    </div>
                  ))}
                </div>
              ) : null}

              {segment.howToValidate ? (
                <p className="mt-auto rounded-2xl bg-cream px-4 py-3 text-sm leading-relaxed">
                  <span className="font-semibold">How to check: </span>
                  {segment.howToValidate}
                </p>
              ) : null}
            </motion.li>
          );
        })}
      </ol>

      {customers.assumptions.length > 0 ? (
        <details className="mt-4 rounded-2xl border border-dashed border-sand-deep px-5 py-3 text-sm text-muted">
          <summary className="cursor-pointer font-medium text-ink">Assumptions behind these segments</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {customers.assumptions.map((assumption) => (
              <li key={assumption}>{assumption}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted">{title}</p>
      <ul className="mt-2 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm leading-relaxed">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-sun" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
