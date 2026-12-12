"use client";

import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { buyerModelLabel } from "@/lib/intelligence/opportunities";
import type { OpportunityView } from "@/lib/server/opportunities/pipeline";
import { RESEARCH_STAGES, stageStatus } from "@/lib/workspace/opportunity-categories";
import type { WebsiteHints } from "@/components/workspace/opportunities/opportunity-experience";
import { cn } from "@/lib/utils";

/**
 * A running research run, as it is stored: real phases, real counts, and
 * whatever earlier steps already verified. Nothing here is simulated.
 */
export function ResearchProgress({ analysisId, view, hints, now }: { analysisId: string; view: OpportunityView; hints: WebsiteHints; now: number | null }) {
  const { progress, live } = view;
  const strategy = live?.strategy ?? null;
  const competitors = live?.competitors ?? [];
  const minutes = now === null ? null : Math.max(0, Math.round((now - Date.parse(view.startedAt)) / 60_000));
  const counts: Record<string, string | null> = {
    understand: strategy ? buyerModelLabel(strategy.archetype, live?.developerAudience ?? false) : null,
    competitors: progress.competitors ? `${progress.competitors} verified` : null,
    discover: progress.queriesPlanned ? `${progress.queriesRun} of ${progress.queriesPlanned} searches · ${progress.sourcesFound} sources` : null,
    verify: progress.sourcesSelected ? `${progress.sourcesAssessed} of ${progress.sourcesSelected} sources assessed` : null,
    recommend: null,
  };

  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(16rem,1fr)]">
      <div className="bg-ink p-6 text-cream sm:p-8" role="status" aria-live="polite">
        <p className="font-hand text-xl text-sun">Researching on our servers</p>
        <h2 className="mt-1 font-display text-2xl leading-tight font-bold sm:text-3xl">Looking for people and places that matter to {hints.productName}</h2>
        <p className="mt-2 text-sm text-cream/70">
          {minutes === null ? "" : `Started ${minutes < 1 ? "just now" : `${minutes} min ago`}. `}You can leave this page; progress is saved after every step.
          {now !== null && !view.working && now - Date.parse(view.updatedAt) > 45_000 ? " Picking up where it paused…" : ""}
        </p>
        <ol className="mt-6 space-y-3">
          {RESEARCH_STAGES.map((stage) => {
            const status = stageStatus(view.phase, stage);
            return (
              <li key={stage.id} className="flex items-start gap-3">
                <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border", status === "done" ? "border-sun bg-sun text-ink" : status === "active" ? "border-sun text-sun" : "border-cream/30")}>
                  {status === "done" ? <Check aria-hidden="true" className="size-3" /> : status === "active" ? <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" /> : null}
                </span>
                <span>
                  <span className={cn("block text-sm font-semibold", status === "pending" && "text-cream/50")}>{stage.label}</span>
                  {counts[stage.id] && status !== "pending" && <span className="block text-xs text-cream/60 tabular-nums">{counts[stage.id]}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-4">
        {strategy ? (
          <section className="border-t-2 border-sun bg-white p-5 shadow-tile">
            <p className="font-mono text-xs tracking-wider text-scribble uppercase">Who buys · decided by research</p>
            <p className="mt-2 font-display text-lg font-bold">{buyerModelLabel(strategy.archetype, live?.developerAudience ?? false)}</p>
            <p className="mt-1 text-sm text-muted">Buyer: {strategy.buyer}. Day-to-day user: {strategy.endUser}.</p>
            {strategy.segments.length > 0 && <p className="mt-2 text-sm text-muted">Testing: {strategy.segments.map((segment) => segment.name).join("; ")}.</p>}
          </section>
        ) : (
          <section className="border-t-2 border-ink bg-white p-5 shadow-tile">
            <p className="font-mono text-xs tracking-wider text-scribble uppercase">From your website · while research runs</p>
            <p className="mt-2 text-sm leading-relaxed">{hints.audience ?? "Your pages don’t name a clear audience yet."}</p>
            {hints.fix && <p className="mt-3 border-t border-sand-deep pt-3 text-sm"><strong>Website change to consider:</strong> {hints.fix.suggestion}</p>}
          </section>
        )}
        {competitors.length > 0 && (
          <section className="border-t-2 border-sun bg-white p-5 shadow-tile">
            <p className="font-mono text-xs tracking-wider text-scribble uppercase">Verified on their own sites</p>
            <ul className="mt-3 space-y-2.5">
              {competitors.slice(0, 5).map((competitor) => (
                <li key={competitor.name} className="text-sm">
                  <strong>{competitor.name}</strong> <span className="text-xs text-muted capitalize">· {competitor.kind.replace("_", " ")}</span>
                  {competitor.positioning && <p className="line-clamp-1 text-muted">{competitor.positioning}</p>}
                </li>
              ))}
            </ul>
            <Link href={`/analyse/${analysisId}/intelligence`} className="mt-3 inline-block text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">Compare alternatives →</Link>
          </section>
        )}
      </div>
    </section>
  );
}
