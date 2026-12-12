"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ProspectResults } from "@/components/workspace/customers/prospect-results";
import { researchDate } from "@/components/workspace/customers/research-date";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import type { ResearchView } from "@/lib/intelligence/prospects";

// Keep the CSV helper available to existing callers.
export { prospectsCsv } from "@/components/workspace/customers/prospects-csv";

const STAGES: Record<ResearchView["step"], string> = {
  plan: "Planning focused searches",
  search: "Finding company websites",
  read: "Reading public company pages",
  assess: "Checking fit and evidence",
  done: "Complete",
};

export function CustomerDiscovery({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const [research, setResearch] = useState<ResearchView | null>(snapshot.research);
  const [active, setActive] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const act = useCallback(async (action: "start" | "advance") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setRequestError("");
    try {
      const response = await fetch(`/api/analyses/${snapshot.id}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ action }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Research request failed");
      if (!body.research) throw new Error("Research run was not found");
      setResearch(body.research);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "Research request failed");
      setActive(false);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [snapshot.id]);

  // Navigation is read-only. Only Discover or Resume opts into provider work.
  useEffect(() => {
    if (!active || !research || research.status === "completed" || research.status === "failed") return;
    const delay = research.status === "running" ? 3000 : 200;
    const timer = setTimeout(() => void act("advance"), delay);
    return () => clearTimeout(timer);
  }, [act, active, research]);

  const hasSegments = Boolean(snapshot.customers?.segments.length);
  return (
    <div className="workspace-container space-y-8 py-8">
      <section
        className="flex flex-wrap items-center justify-between gap-4 rounded-[1.25rem] border border-sand-deep bg-white p-5 shadow-tile sm:p-6"
      >
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-muted">Customer discovery</p>
          <h2 className="mt-1 font-display text-2xl font-bold">Find companies with a relevant workflow</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Public evidence supports possible fit. It does not prove demand or buying intent.
          </p>
        </div>
        {(!research || research.status === "failed") && (!research || research.error?.retryable !== false) && (
          <button
            type="button"
            disabled={busy || !hasSegments}
            onClick={() => { setActive(true); void act("start"); }}
            className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-cream disabled:opacity-50"
          >
            {research ? "Retry research" : "Discover customers"}
          </button>
        )}
      </section>
      {requestError && (
        <p role="alert" className="text-sm text-coral">
          {requestError}{" "}
          <button type="button" className="underline" onClick={() => setRequestError("")}>
            Dismiss
          </button>
        </p>
      )}
      {!hasSegments && (
        <p className="rounded-xl border border-sand-deep bg-white p-5 text-sm">
          This analysis has no customer segments yet. Complete or rerun the customer analysis first.
        </p>
      )}
      {research && (research.status === "queued" || research.status === "running") && (
        <ResearchProgress
          research={research}
          active={active}
          busy={busy}
          onToggle={() => setActive((current) => !current)}
        />
      )}
      {research?.status === "failed" && <ResearchFailure research={research} />}
      {research?.result && <ProspectResults result={research.result} />}
      {!research?.result && hasSegments && (
        <details className="rounded-xl border border-sand-deep bg-white p-5">
          <summary className="cursor-pointer font-semibold">Customer segment hypotheses</summary>
          <ul className="mt-3 space-y-2 text-sm">
            {snapshot.customers!.segments.map((segment) => (
              <li key={segment.name}>
                <strong>{segment.name}</strong> · {segment.whyTheyFit}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ResearchProgress({
  research, active, busy, onToggle,
}: {
  research: ResearchView;
  active: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <section aria-live="polite" className="rounded-xl border border-sand-deep bg-sun-soft p-5">
      <p className="font-semibold">{STAGES[research.step]}</p>
      <p className="mt-1 text-sm text-muted">
        {research.progress.queries} searches · {research.progress.candidates} candidate companies ·{" "}
        {research.progress.pagesRead}/{research.progress.pagesPlanned} pages read
      </p>
      <p className="mt-1 text-xs text-muted">
        Started {researchDate(research.startedAt)}. You can leave and return; progress is saved.
      </p>
      <button
        type="button"
        disabled={busy && !active}
        onClick={onToggle}
        className="mt-3 text-sm font-semibold underline"
      >
        {active ? "Pause research" : "Resume research"}
      </button>
    </section>
  );
}

function ResearchFailure({ research }: { research: ResearchView }) {
  return (
    <section role="alert" className="rounded-xl border border-sand-deep bg-white p-5">
      <p className="font-semibold">{research.error?.title ?? "Research stopped"}</p>
      <p className="mt-1 text-sm text-muted">{research.error?.message ?? "The run could not finish."}</p>
      <p className="mt-2 text-xs text-muted">
        Your website and product analysis are unaffected.
        {research.error?.retryable === false ? " Fix the configuration before trying again." : ""}
      </p>
    </section>
  );
}
