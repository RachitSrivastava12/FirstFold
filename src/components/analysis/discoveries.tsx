"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Lightbulb } from "lucide-react";
import { BasisBadge, EvidenceQuote, SourceChips, type SourceMap } from "@/components/analysis/evidence";
import type { Fact, ProductProfile } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

/**
 * The first findings, shown the moment product understanding completes.
 * Every card shows whether it's stated on the site or our reading of it.
 */

function useReveal(index: number) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return {};
  return {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.5, delay: index * 0.07, ease: [0.22, 1, 0.36, 1] as const },
  };
}

function FactCard({
  label,
  fact,
  sources,
  index,
  className,
  large,
}: {
  label: string;
  fact: Fact;
  sources: SourceMap;
  index: number;
  className?: string;
  large?: boolean;
}) {
  const reveal = useReveal(index);
  return (
    <motion.article {...reveal} className={cn("flex flex-col gap-3 rounded-[1.5rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-6", className)}>
      <header className="flex items-start justify-between gap-3">
        <h3 className="font-mono text-xs uppercase tracking-[0.08em] text-muted">{label}</h3>
        <BasisBadge basis={fact.basis} />
      </header>
      {fact.value ? (
        <p className={cn("text-pretty text-ink", large ? "font-display text-2xl font-bold leading-tight tracking-tight" : "leading-relaxed")}>
          {fact.value}
        </p>
      ) : (
        <p className="text-muted italic">Your website doesn&apos;t make this clear.</p>
      )}
      {fact.evidence ? <EvidenceQuote text={fact.evidence} /> : null}
      <SourceChips keys={fact.sources} sources={sources} className="mt-auto pt-1" />
    </motion.article>
  );
}

export function Discoveries({ profile, sources }: { profile: ProductProfile; sources: SourceMap }) {
  const recommendation = profile.positioningRecommendation;
  const reveal = useReveal(5);

  return (
    <section aria-labelledby="discoveries-title" className="mt-16 sm:mt-20">
      <SectionTitle id="discoveries-title" eyebrow="first discoveries">
        What your website tells people
      </SectionTitle>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FactCard label="Product" fact={profile.productName} sources={sources} index={0} large />
        <FactCard label="What it does" fact={profile.description} sources={sources} index={1} className="lg:col-span-2" />
        <FactCard label="Problem it solves" fact={profile.primaryProblem} sources={sources} index={2} />
        <FactCard label="Who it appears to serve" fact={profile.targetAudience} sources={sources} index={3} />
        <FactCard label="Value proposition today" fact={profile.valueProposition} sources={sources} index={4} />

        <motion.article
          {...reveal}
          className="relative flex flex-col gap-3 overflow-hidden rounded-[1.5rem] border border-ink/10 bg-sun-soft p-5 shadow-tile sm:col-span-2 sm:p-7 lg:col-span-3"
        >
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.08em] text-ink">
              <Lightbulb aria-hidden="true" className="size-4" />
              One positioning opportunity
            </h3>
            <BasisBadge basis="recommendation" className="bg-white/70" />
          </header>
          <p className="max-w-3xl font-display text-[clamp(1.35rem,2.6vw,1.75rem)] font-bold leading-snug tracking-tight text-balance">
            {recommendation.recommendation}
          </p>
          <div className="grid gap-4 text-sm leading-relaxed sm:grid-cols-2">
            {recommendation.rationale ? (
              <p>
                <span className="font-semibold">Why: </span>
                {recommendation.rationale}
              </p>
            ) : null}
            {recommendation.howToValidate ? (
              <p>
                <span className="font-semibold">Test it first: </span>
                {recommendation.howToValidate}
              </p>
            ) : null}
          </div>
          <SourceChips keys={recommendation.sources} sources={sources} />
        </motion.article>
      </div>
    </section>
  );
}

export function SectionTitle({ id, eyebrow, children, aside }: { id: string; eyebrow: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="-rotate-2 font-hand text-2xl font-bold text-scribble">{eyebrow}</p>
        <h2 id={id} className="mt-1 font-display text-[clamp(1.75rem,3.6vw,2.5rem)] font-bold leading-tight tracking-[-0.03em] text-balance">
          {children}
        </h2>
      </div>
      {aside}
    </div>
  );
}
