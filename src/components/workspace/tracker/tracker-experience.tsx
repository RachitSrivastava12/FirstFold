"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { CopyButton } from "@/components/workspace/copy-button";
import { Drawer } from "@/components/workspace/drawer";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import type { Opportunity } from "@/lib/intelligence/opportunities";
import type { TrackedOpportunity, TrackerStatus } from "@/lib/server/product-store";
import { CATEGORY_LABELS, categoryOf } from "@/lib/workspace/opportunity-categories";
import { cn } from "@/lib/utils";

export const STATUS_LABELS: Record<TrackerStatus, string> = {
  saved: "Saved",
  contacted: "Contacted",
  replied: "Replied",
  conversation_booked: "Conversation booked",
  customer: "Customer",
  dismissed: "Dismissed",
};
const PIPELINE: TrackerStatus[] = ["saved", "contacted", "replied", "conversation_booked", "customer"];
const FREE_TRACKED = 3;

/**
 * The founder's short list. Every change is saved on the server; nothing is
 * ever sent to anyone from here.
 */
export function TrackerExperience({ analysisId, opportunities, paid, initialEntries, researchDone, usedSlots }: {
  analysisId: string;
  opportunities: Opportunity[];
  paid: boolean;
  initialEntries: TrackedOpportunity[];
  researchDone: boolean;
  /** Explorer saves counted across the owner's workspaces (the cap is per owner). */
  usedSlots: number;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const endpoint = `/api/analyses/${analysisId}/tracker`;
  const byId = new Map(opportunities.map((item) => [item.id, item]));
  const active = entries.filter((entry) => entry.status !== "dismissed");
  const dismissed = entries.filter((entry) => entry.status === "dismissed");
  const selected = entries.find((entry) => entry.opportunityId === selectedId) ?? null;

  async function update(entry: TrackedOpportunity, changes: Partial<TrackedOpportunity>) {
    const next = { ...entry, ...changes };
    setEntries((current) => current.map((item) => (item.opportunityId === entry.opportunityId ? next : item)));
    setSaving("saving");
    setError("");
    const response = await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ opportunityId: next.opportunityId, status: next.status, notes: next.notes, draft: next.draft }) }).catch(() => null);
    if (!response?.ok) {
      const body = await response?.json().catch(() => null);
      setEntries((current) => current.map((item) => (item.opportunityId === entry.opportunityId ? entry : item)));
      setError(body?.error?.message ?? "Couldn’t save your change. Try again.");
      setSaving("idle");
      return;
    }
    const body = await response.json();
    setEntries((current) => current.map((item) => (item.opportunityId === entry.opportunityId ? body.entry : item)));
    setSaving("saved");
  }

  const edit = (changes: Partial<TrackedOpportunity>) => selected && setEntries((current) => current.map((item) => (item.opportunityId === selected.opportunityId ? { ...item, ...changes } : item)));

  return (
    <div className="workspace-container space-y-6 py-7 sm:py-9">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-deep pb-5">
        <div className="max-w-2xl">
          <p className="font-mono text-xs tracking-wider text-scribble uppercase">Tracker</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight">Keep the good leads moving</h2>
          <p className="mt-2 text-sm text-muted">Your short list, with evidence, notes and drafts. FirstFold never sends messages for you.</p>
        </div>
        {!paid && <p className="text-xs text-muted tabular-nums">Explorer: {Math.min(usedSlots, FREE_TRACKED)} of {FREE_TRACKED} saves used</p>}
      </header>

      {active.length > 0 && (
        <ol className="flex flex-wrap gap-2 text-xs" aria-label="Pipeline">
          {PIPELINE.map((status) => (
            <li key={status} className="rounded-full border border-sand-deep bg-white px-3 py-1.5">
              {STATUS_LABELS[status]} <strong className="tabular-nums">{active.filter((entry) => entry.status === status).length}</strong>
            </li>
          ))}
        </ol>
      )}

      {!paid && usedSlots >= FREE_TRACKED && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sun bg-sun-soft/60 p-4 text-sm">
          <span>Explorer tracks three opportunities. Everything you saved stays here; Founder Pass removes the limit.</span>
          <UpgradeButton analysisId={analysisId} label="Track more · $19" />
        </div>
      )}
      {error && <p role="alert" className="rounded-xl border border-coral/40 bg-white p-3 text-sm text-coral">{error}</p>}

      {active.length ? (
        <ul className="divide-y divide-sand-deep border border-sand-deep bg-white shadow-tile">
          {active.map((entry) => {
            const item = byId.get(entry.opportunityId);
            return (
              <li key={entry.opportunityId} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
                <button type="button" onClick={() => setSelectedId(entry.opportunityId)} className="min-w-0 text-left">
                  <p className="text-xs text-muted">{item ? CATEGORY_LABELS[categoryOf(item)] : "Saved opportunity"} · updated {new Date(entry.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
                  <p className="mt-0.5 font-display text-lg font-bold">{item?.subject.name ?? "Opportunity no longer in this research"}</p>
                  <p className="line-clamp-1 text-sm text-muted">{entry.notes ? `Note: ${entry.notes}` : item?.action.summary ?? ""}</p>
                </button>
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor={`status-${entry.opportunityId}`}>Status for {item?.subject.name ?? "opportunity"}</label>
                  <select id={`status-${entry.opportunityId}`} value={entry.status} onChange={(event) => void update(entry, { status: event.target.value as TrackerStatus })} className="rounded-full border border-sand-deep bg-white px-3 py-2 text-sm font-semibold">
                    {(Object.keys(STATUS_LABELS) as TrackerStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                  </select>
                  <button type="button" onClick={() => setSelectedId(entry.opportunityId)} className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream">Open</button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-2xl border border-dashed border-sand-deep bg-white/70 p-7">
          <p className="font-display text-xl font-bold">{researchDone ? "Nothing saved yet" : "Your tracker fills from research"}</p>
          <p className="mt-1 max-w-xl text-sm text-muted">{researchDone ? "Open an opportunity, check its evidence, and save the ones worth pursuing. Your notes, draft and status live here." : "Run opportunity research first. Then save the people, companies and channels worth pursuing."}</p>
          <Link href={`/analyse/${analysisId}/opportunities`} className="mt-4 inline-block rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-cream">{researchDone ? "Browse opportunities" : "Go to research"} →</Link>
        </div>
      )}

      {dismissed.length > 0 && (
        <details className="group text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold text-muted">Dismissed ({dismissed.length}) <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" /></summary>
          <ul className="mt-3 space-y-2">
            {dismissed.map((entry) => (
              <li key={entry.opportunityId} className="flex items-center justify-between gap-3 rounded-xl border border-sand-deep bg-white/70 px-4 py-3">
                <span>{byId.get(entry.opportunityId)?.subject.name ?? "Opportunity"}</span>
                <button type="button" className="text-xs font-semibold underline" onClick={() => void update(entry, { status: "saved" })}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Drawer open={!!selected} onClose={() => { setSelectedId(null); setSaving("idle"); }} title={(selected && byId.get(selected.opportunityId)?.subject.name) ?? "Saved opportunity"} description={selected ? STATUS_LABELS[selected.status] : undefined}>
        {selected && (() => {
          const item = byId.get(selected.opportunityId);
          const persist = () => void update(selected, {});
          return (
            <div className="space-y-5 text-sm leading-relaxed">
              {item ? (
                <>
                  <p>{item.summary}</p>
                  <p className="rounded-xl bg-sun-soft/60 p-3"><strong>Next step:</strong> {item.action.summary}</p>
                  <section>
                    <h3 className="font-mono text-xs tracking-wider text-scribble uppercase">Evidence</h3>
                    {item.evidence.map((evidence) => (
                      <blockquote key={evidence.url + evidence.excerpt} className="mt-2 border-l-4 border-sun bg-cream/70 p-3">
                        “{evidence.excerpt}”
                        <a href={evidence.url} target="_blank" rel="noopener noreferrer" className="mt-1 flex items-center gap-1 text-xs text-muted underline-offset-4 hover:underline">Original source <ArrowUpRight aria-hidden="true" className="size-3" /></a>
                      </blockquote>
                    ))}
                  </section>
                </>
              ) : <p className="text-muted">This opportunity is no longer in the latest research result. Your notes are kept.</p>}
              <label className="block font-semibold">Status
                <select value={selected.status} onChange={(event) => void update(selected, { status: event.target.value as TrackerStatus })} className="mt-2 block w-full rounded-lg border border-sand-deep bg-white p-3 font-normal">
                  {(Object.keys(STATUS_LABELS) as TrackerStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                </select>
              </label>
              <label className="block font-semibold">Notes
                <textarea value={selected.notes} onChange={(event) => edit({ notes: event.target.value })} onBlur={persist} maxLength={2000} rows={4} placeholder="Who you spoke to, what they said, when to follow up" className="mt-2 w-full rounded-lg border border-sand-deep bg-white p-3 font-normal" />
              </label>
              <label className="block font-semibold">Outreach draft
                <textarea value={selected.draft} onChange={(event) => edit({ draft: event.target.value })} onBlur={persist} maxLength={1200} rows={6} placeholder="Write your first message in your own voice" className="mt-2 w-full rounded-lg border border-sand-deep bg-white p-3 font-normal" />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <CopyButton text={selected.draft} description="outreach draft" />
                <span className={cn("text-xs", saving === "saved" ? "text-leaf" : "text-muted")} aria-live="polite">{saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : "Changes save when you leave a field"}</span>
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
}
