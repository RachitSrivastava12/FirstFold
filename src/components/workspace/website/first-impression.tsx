import { ArrowDown, CircleCheck } from "lucide-react";
import { HomepagePreview } from "@/components/workspace/website/homepage-preview";
import { Label } from "@/components/workspace/section-title";
import type { HomepageView } from "@/lib/analysis/types";
import type { WebsiteAssessment } from "@/lib/intelligence/schema";
import { formatDate } from "@/lib/workspace/format";

type HeroCopy = { headline: string | null; subheadline: string | null; cta: string | null };

/**
 * Section A: what a visitor sees and takes away in the first seconds, and the
 * one thing to change first. Works with or without the website review.
 */
export function FirstImpression({
  domain,
  homepage,
  screenshotUrl,
  assessment,
  legacyCopy,
}: {
  domain: string;
  homepage: HomepageView | null;
  screenshotUrl: string | null;
  assessment: WebsiteAssessment | null;
  /** For analyses without a review: verbatim homepage metadata. */
  legacyCopy: HeroCopy;
}) {
  const copy: HeroCopy = assessment
    ? {
        headline: assessment.firstImpression.headline?.text ?? legacyCopy.headline,
        subheadline: assessment.firstImpression.subheadline?.text ?? null,
        cta: assessment.firstImpression.primaryCta?.text ?? null,
      }
    : legacyCopy;
  const topFix = assessment?.fixes[0] ?? null;
  const captured = formatDate(homepage?.extractedAt);

  return (
    <section aria-labelledby="first-impression-title" className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <h2 id="first-impression-title" className="sr-only">
        First impression
      </h2>

      <div className="order-2 lg:order-1">
        <HomepagePreview
          domain={domain}
          screenshotUrl={screenshotUrl}
          caption={`Your homepage as we captured it${captured ? ` on ${captured}` : ""}, at desktop width.`}
          fallback={<TextPreview copy={copy} />}
        />
      </div>

      <div className="order-1 flex min-w-0 flex-col gap-6 lg:order-2">
        <div>
          <Label>{assessment?.firstImpression.headline ? "Your headline" : "Your homepage's first heading"}</Label>
          {copy.headline ? (
            <p className="mt-2 font-display text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-bold tracking-[-0.03em] text-balance">
              “{copy.headline}”
            </p>
          ) : (
            <p className="mt-2 text-muted">We couldn&apos;t identify a clear headline on your homepage.</p>
          )}
          {copy.subheadline ? <p className="mt-3 leading-relaxed text-muted text-pretty">{copy.subheadline}</p> : null}
          {copy.cta ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-muted">
              Main button
              <span className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-cream">{copy.cta}</span>
            </p>
          ) : null}
        </div>

        {assessment?.firstImpression.summary ? (
          <div className="border-t border-sand-deep/70 pt-5">
            <Label>What comes across</Label>
            <p className="mt-2 leading-relaxed text-pretty">{assessment.firstImpression.summary}</p>
          </div>
        ) : null}

        {assessment ? (
          topFix ? (
            <a
              href="#fix-1"
              className="group relative flex flex-col gap-1 rounded-2xl border border-ink/10 bg-sun-soft px-5 py-4 transition-[border-color] hover:border-ink/30"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="font-mono text-[0.6875rem] tracking-[0.08em] uppercase">Fix this first</span>
                <span aria-hidden="true" className="-rotate-3 font-hand text-xl leading-none font-bold text-scribble">
                  start here
                </span>
              </span>
              <span className="font-display text-lg leading-snug font-bold tracking-tight text-balance">{topFix.title}</span>
              <span className="inline-flex items-center gap-1 text-sm font-medium text-ink/75 group-hover:text-ink">
                Why, and what to try
                <ArrowDown aria-hidden="true" className="size-3.5" />
              </span>
            </a>
          ) : (
            <p className="flex items-start gap-3 rounded-2xl bg-leaf-soft/70 px-5 py-4 text-sm leading-relaxed">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-leaf" />
              Nothing urgent stood out: your homepage covers the basics a first-time visitor needs.
            </p>
          )
        ) : null}
      </div>
    </section>
  );
}

/** The fallback inside the browser frame: the extracted words, plainly set. */
function TextPreview({ copy }: { copy: HeroCopy }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[0.625rem] tracking-[0.1em] text-faint uppercase">Not a screenshot · text from your homepage</p>
      {copy.headline ? (
        <p className="font-display text-[clamp(1.25rem,2.6vw,1.75rem)] leading-tight font-bold tracking-tight text-balance">
          {copy.headline}
        </p>
      ) : null}
      {copy.subheadline ? <p className="line-clamp-3 text-sm leading-relaxed text-muted">{copy.subheadline}</p> : null}
      {copy.cta ? (
        <span className="w-fit rounded-full border border-dashed border-ink/40 px-3 py-1 text-xs font-semibold">{copy.cta}</span>
      ) : null}
    </div>
  );
}
