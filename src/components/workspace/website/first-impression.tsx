import { ArrowDown, CircleCheck, Ruler, TriangleAlert } from "lucide-react";
import { HomepagePreview } from "@/components/workspace/website/homepage-preview";
import { Label } from "@/components/workspace/section-title";
import type { HomepageView } from "@/lib/analysis/types";
import type { Hero } from "@/lib/intelligence/hero";
import type { WebsiteAssessment } from "@/lib/intelligence/schema";
import { formatDate } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";
import { normalizeHeroSpacing } from "@/lib/workspace/website-presentation";

type HeroCopy = {
  eyebrow: string | null;
  headline: string | null;
  supporting: string | null;
  primaryCta: string | null;
  secondaryCta: string | null;
  /** Why this copy may not be what visitors see first. Null when it was measured reliably. */
  caution: string | null;
  alternatives: string[];
  notes: string[];
};

/** The hero, from the most reliable source available for this analysis. */
export function resolveHero(homepage: HomepageView | null, assessment: WebsiteAssessment | null): HeroCopy {
  const hero: Hero | null = homepage?.hero ?? null;
  if (hero?.headline) {
    const reliable = hero.method === "rendered" && hero.confidence !== "low";
    return {
      eyebrow: hero.eyebrow,
      headline: normalizeHeroSpacing(hero.headline),
      supporting: hero.supporting,
      primaryCta: hero.primaryCta,
      secondaryCta: hero.secondaryCta,
      caution: reliable
        ? null
        : hero.method === "structure"
          ? "Taken from your page structure, not measured. It may not be the line visitors read first."
          : "Several lines are similarly prominent, so we can't be sure which one visitors read first.",
      alternatives: hero.alternatives,
      notes: hero.notes.filter((note) => !note.startsWith("Several lines") && !note.startsWith("We couldn't measure")),
    };
  }
  const legacy = assessment?.firstImpression;
  return {
    eyebrow: null,
    headline: legacy?.headline?.text ?? homepage?.firstHeading ?? null,
    supporting: legacy?.subheadline?.text ?? homepage?.description ?? null,
    primaryCta: legacy?.primaryCta?.text ?? null,
    secondaryCta: null,
    caution: "Identified by an earlier version of FirstFold that only read page text. It may not be the line visitors see first.",
    alternatives: [],
    notes: [],
  };
}

/**
 * The top of Website Analysis: the captured homepage, the hero as visitors
 * see it, and a four-line executive summary that answers the page's three
 * questions before anything else.
 */
export function FirstImpression({
  domain,
  homepage,
  assessment,
}: {
  domain: string;
  homepage: HomepageView | null;
  assessment: WebsiteAssessment | null;
}) {
  const copy = resolveHero(homepage, assessment);
  const captured = formatDate(homepage?.extractedAt);

  return (
    <section aria-labelledby="overview-title" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <h2 id="overview-title" className="sr-only">
        Overview
      </h2>

      <div className="order-2 flex min-w-0 flex-col gap-6 lg:order-1">
        <HomepagePreview
          domain={domain}
          screenshotUrl={homepage?.screenshotUrl ?? null}
          caption={`Your homepage as we captured it${captured ? ` on ${captured}` : ""}, at desktop width.`}
          fallback={<TextPreview copy={copy} />}
        />
        <HeroBreakdown copy={copy} />
      </div>

      <div className="order-1 min-w-0 lg:order-2">{assessment ? <AtAGlance assessment={assessment} /> : null}</div>
    </section>
  );
}

function HeroBreakdown({ copy }: { copy: HeroCopy }) {
  if (!copy.headline) {
    return <p className="text-sm text-muted">We couldn&apos;t identify a clear headline on your homepage.</p>;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>Your hero</Label>
        {copy.caution ? null : (
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <Ruler aria-hidden="true" className="size-3" />
            Measured on the rendered page
          </span>
        )}
      </div>
      {copy.eyebrow ? (
        <p className="font-mono text-xs tracking-[0.04em] text-muted">
          <span className="sr-only">Eyebrow: </span>
          {copy.eyebrow}
        </p>
      ) : null}
      <p className="font-display text-[clamp(1.35rem,2.6vw,1.75rem)] leading-[1.12] font-bold tracking-[-0.025em] text-balance">
        <span className="sr-only">Headline: </span>“{copy.headline}”
      </p>
      {copy.supporting ? (
        <p className="text-[0.9375rem] leading-relaxed text-muted text-pretty">
          <span className="sr-only">Supporting line: </span>
          {copy.supporting}
        </p>
      ) : null}
      {copy.primaryCta || copy.secondaryCta ? (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          {copy.primaryCta ? (
            <span className="rounded-full bg-ink px-3 py-1 font-semibold text-cream">
              <span className="sr-only">Primary button: </span>
              {copy.primaryCta}
            </span>
          ) : null}
          {copy.secondaryCta ? (
            <span className="rounded-full border border-ink/30 px-3 py-1 font-semibold">
              <span className="sr-only">Secondary button: </span>
              {copy.secondaryCta}
            </span>
          ) : null}
        </p>
      ) : null}
      {copy.caution || copy.notes.length > 0 ? (
        <ul className="mt-1 flex flex-col gap-1.5 text-xs leading-relaxed text-muted">
          {copy.caution ? (
            <li className="flex gap-2">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-coral" />
              <span>
                {copy.caution}
                {copy.alternatives.length > 0 ? ` Also prominent: ${copy.alternatives.map((text) => `“${text}”`).join(", ")}.` : ""}
              </span>
            </li>
          ) : null}
          {copy.notes.map((note) => (
            <li key={note} className="flex gap-2">
              <Ruler aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-faint" />
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Four answers a founder can read in ten seconds. Derived, never generated separately, so they can't disagree. */
function AtAGlance({ assessment }: { assessment: WebsiteAssessment }) {
  const topFix = assessment.fixes[0] ?? null;
  const strength = assessment.strengths[0] ?? null;
  const rows = [
    { label: "First impression", value: assessment.firstImpression.summary || "We couldn't summarise the first impression.", href: null },
    {
      label: "Most important issue",
      value: topFix ? `${topFix.title}${topFix.location ? ` (${topFix.location})` : ""}` : "Nothing urgent on the pages we read.",
      href: topFix ? "#fix-1" : null,
    },
    { label: "Strongest element", value: strength?.title ?? "Nothing we could back with a quote.", href: strength ? "#working-title" : null },
    {
      label: "Next action",
      value: topFix?.suggestion ?? "Keep your hero as it is, and confirm it with a five-second test with five people from your audience.",
      href: null,
    },
  ];

  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile">
      <div className="flex items-center justify-between gap-3 border-b border-sand-deep/60 bg-cream/60 px-5 py-3">
        <p className="font-mono text-[0.6875rem] tracking-[0.08em] uppercase">At a glance</p>
        <span aria-hidden="true" className="-rotate-3 font-hand text-lg leading-none font-bold text-scribble">
          {topFix ? "start here" : "looking good"}
        </span>
      </div>
      <dl className="divide-y divide-sand-deep/60">
        {rows.map((row, index) => (
          <div key={row.label} className={cn("grid gap-1 px-5 py-3.5 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-4", index === 3 && topFix && "bg-sun-soft/70")}>
            <dt className="text-xs font-semibold tracking-wide text-muted uppercase sm:pt-0.5">{row.label}</dt>
            <dd className="text-[0.9375rem] leading-relaxed text-pretty">
              {row.href ? (
                <a href={row.href} className="group inline-flex items-start gap-1.5 font-medium underline-offset-4 hover:underline">
                  {row.value}
                  <ArrowDown aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-muted group-hover:text-ink" />
                </a>
              ) : index === 3 && !topFix ? (
                <span className="inline-flex items-start gap-1.5">
                  <CircleCheck aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-leaf" />
                  {row.value}
                </span>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The fallback inside the browser frame: the words we read, plainly set. */
function TextPreview({ copy }: { copy: HeroCopy }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[0.625rem] tracking-[0.1em] text-faint uppercase">Not a screenshot · text from your homepage</p>
      {copy.headline ? (
        <p className="font-display text-[clamp(1.25rem,2.6vw,1.75rem)] leading-tight font-bold tracking-tight text-balance">{copy.headline}</p>
      ) : null}
      {copy.supporting ? <p className="line-clamp-3 text-sm leading-relaxed text-muted">{copy.supporting}</p> : null}
      {copy.primaryCta ? (
        <span className="w-fit rounded-full border border-dashed border-ink/40 px-3 py-1 text-xs font-semibold">{copy.primaryCta}</span>
      ) : null}
    </div>
  );
}
