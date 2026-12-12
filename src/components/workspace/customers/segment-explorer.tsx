"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { FlaskConical } from "lucide-react";
import { EvidenceQuote, SourceChips, toSourceMap } from "@/components/analysis/evidence";
import type { SourceView } from "@/lib/analysis/types";
import type { CustomerSegment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

export const CONFIDENCE: Record<CustomerSegment["confidence"], { label: string; meaning: string; dot: string }> = {
  high: { label: "Strong fit", meaning: "Your website clearly speaks to them.", dot: "bg-leaf" },
  medium: { label: "Likely fit", meaning: "A reasonable reading of your website.", dot: "bg-sun" },
  low: { label: "Worth testing", meaning: "Plausible, with little on your website to back it.", dot: "bg-faint" },
};

/**
 * The customer hypotheses as a list-and-detail explorer: names on the left
 * (or across the top on small screens), one segment in depth on the right.
 * Implements the WAI-ARIA tabs pattern with arrow-key navigation.
 */
export function SegmentExplorer({ segments, sources }: { segments: CustomerSegment[]; sources: SourceView[] }) {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();
  const sourceMap = useMemo(() => toSourceMap(sources), [sources]);
  const segment = segments[selected] ?? segments[0];

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = segments.length - 1;
    const next =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setSelected(next);
    tabs.current[next]?.focus();
  }

  if (!segment) return null;

  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-6">
      <div
        role="tablist"
        aria-label="Customer hypotheses"
        aria-orientation="vertical"
        className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:flex-col lg:overflow-visible"
      >
        {segments.map((item, index) => {
          const active = index === selected;
          const confidence = CONFIDENCE[item.confidence];
          return (
            <button
              key={item.name}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              id={`${baseId}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${baseId}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => setSelected(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(
                "flex w-64 shrink-0 flex-col gap-1 rounded-2xl border px-4 py-3 text-left transition-[background-color,border-color] lg:w-auto",
                active
                  ? "border-ink/15 bg-white shadow-tile"
                  : "border-transparent bg-sand/45 hover:border-sand-deep hover:bg-white/70",
              )}
            >
              <span className="flex items-center gap-2 text-xs text-muted">
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", confidence.dot)} />
                {confidence.label}
                {index === 0 ? <span className="text-faint">· most promising</span> : null}
              </span>
              <span className={cn("text-[0.9375rem] leading-snug text-pretty", active ? "font-semibold" : "font-medium")}>
                {item.name}
              </span>
            </button>
          );
        })}
      </div>

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${selected}`}
        tabIndex={0}
        className="min-w-0 rounded-[1.25rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-7"
      >
        <SegmentDetail segment={segment} sources={sourceMap} />
      </div>
    </div>
  );
}

function SegmentDetail({ segment, sources }: { segment: CustomerSegment; sources: ReturnType<typeof toSourceMap> }) {
  const confidence = CONFIDENCE[segment.confidence];
  // Analyses from before adoption and purchase were separated keep one list.
  const legacy = segment.adoptionDrivers.length === 0 && segment.purchaseTriggers.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden="true" className={cn("size-2 rounded-full", confidence.dot)} />
          <span className="font-semibold text-ink">{confidence.label}.</span> {confidence.meaning}
        </p>
        <h3 className="mt-2 font-display text-[1.45rem] leading-tight font-bold tracking-[-0.02em] text-balance">
          {segment.name}
        </h3>
        {segment.description ? <p className="mt-1.5 text-muted text-pretty">{segment.description}</p> : null}
      </div>

      {segment.whyTheyFit ? (
        <div className="border-l-2 border-sun pl-4">
          <p className="font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">Why they might need it</p>
          <p className="mt-1.5 leading-relaxed text-pretty">{segment.whyTheyFit}</p>
        </div>
      ) : null}

      <div className={cn("grid gap-5 border-t border-sand-deep/60 pt-5", legacy ? "sm:grid-cols-2" : "md:grid-cols-3")}>
        <BulletList title="What hurts" items={segment.painPoints} />
        {legacy ? (
          <BulletList title="What motivates them" items={segment.buyingMotivations} />
        ) : (
          <>
            <BulletList title="Why they'd try it" items={segment.adoptionDrivers} />
            <BulletList title="What would make them pay" items={segment.purchaseTriggers} />
          </>
        )}
      </div>

      {segment.signals.length > 0 ? (
        <details className="group/signals">
          <summary className="cursor-pointer text-sm font-medium text-muted marker:text-faint hover:text-ink">
            Signals on your website ({segment.signals.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-3">
            {segment.signals.map((signal) => (
              <li key={signal.evidence} className="flex flex-col gap-1.5">
                <EvidenceQuote text={signal.evidence} />
                <SourceChips keys={signal.sources} sources={sources} className="pl-3" />
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="text-sm text-muted">No direct quote on your website points to this group. It&apos;s our reading of what the product does.</p>
      )}

      {segment.howToValidate ? (
        <p className="flex gap-2.5 rounded-xl bg-cream px-4 py-3 text-sm leading-relaxed">
          <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-scribble" />
          <span>
            <span className="font-semibold">How to check this is real: </span>
            {segment.howToValidate}
          </span>
        </p>
      ) : null}
    </div>
  );
}

function BulletList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">{title}</p>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-faint italic">Nothing specific.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map((item) => (
            <li key={item} className="flex gap-2 text-sm leading-relaxed">
              <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-sun" />
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
