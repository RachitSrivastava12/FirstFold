"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Bookmark, Download, Search } from "lucide-react";
import { Drawer } from "@/components/workspace/drawer";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { LABEL_TEXT, RESEARCH_TRACKS, TRACK_LABELS, type Opportunity, type OpportunityResearch, type ResearchTrack } from "@/lib/intelligence/opportunities";
import { opportunitiesCsv } from "@/lib/opportunities-csv";
import type { OpportunityView } from "@/lib/server/opportunities/pipeline";

type Payload = { research: OpportunityView | null; entitlement: { founderPass: boolean; credits: number; freeResearchUsed: boolean } };
const TABS = RESEARCH_TRACKS;

export function OpportunityExperience({ analysisId, initial, checkoutCancelled = false }: { analysisId: string; initial: Payload; checkoutCancelled?: boolean }) {
  const [data, setData] = useState(initial);
  const [track, setTrack] = useState<ResearchTrack>("customers");
  const [selected, setSelected] = useState<Opportunity | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = `/api/analyses/${analysisId}/opportunities`;
  const act = useCallback(async (action: "start" | "advance") => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Research could not continue");
      setData(body);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Research could not continue"); setActive(false); }
    finally { setBusy(false); }
  }, [busy, url]);
  useEffect(() => { if (!active || busy || !data.research || data.research.status === "failed" || data.research.status === "completed") return;
    const timer = setTimeout(() => void act("advance"), data.research.status === "running" ? 3000 : 250);
    return () => clearTimeout(timer);
  }, [active, busy, data.research, act]);
  useEffect(() => { let mounted = true; fetch(url, { cache: "no-store" }).then(async (response) => { if (response.ok && mounted) setData(await response.json()); }).catch(() => {}); return () => { mounted = false; }; }, [url]);
  const result: OpportunityResearch | null = data.research?.result ?? null;
  const items = result?.opportunities.filter((item) => item.track === track) ?? [];
  return <div className="workspace-container space-y-7 py-8">
    {checkoutCancelled && <p role="status" className="rounded-xl border border-sand-deep bg-white p-4 text-sm">Checkout was cancelled. Your research and free preview are still here.</p>}
    <section className="rounded-[1.7rem] border border-sand-deep bg-white p-6 shadow-tile sm:p-8">
      <p className="font-mono text-xs uppercase tracking-wider text-scribble">Your next customer action</p>
      <h2 className="mt-2 max-w-2xl font-display text-2xl font-bold sm:text-3xl">Find a real reason to reach out.</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">We check public sources for relevant workflows, stated demand and places to reach buyers. A good fit does not mean anyone is ready to buy.</p>
      {!data.research && <div className="mt-5 flex flex-wrap items-center gap-3"><button className="rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream" onClick={() => { setActive(true); void act("start"); }}>Research opportunities</button><span className="text-xs text-muted">{data.entitlement.founderPass ? `${data.entitlement.credits} credits available.` : data.entitlement.freeResearchUsed ? "Free preview used. Upgrade to run more research." : "One free research run."} Research continues while this page stays open.</span></div>}
      {data.research && data.research.status !== "completed" && data.research.status !== "failed" && <div className="mt-5 rounded-xl bg-sun-soft p-4" role="status"><p className="font-semibold">{phaseLabel(data.research.phase)}</p><p className="mt-1 text-sm text-muted">Saved progress · {data.research.progress.queriesRun} searches complete. You can return and resume.</p><button className="mt-2 text-sm font-bold underline" onClick={() => setActive(!active)}>{active ? "Pause" : "Resume"}</button></div>}
      {data.research?.status === "failed" && <div className="mt-5 rounded-xl border border-coral/30 p-4"><p className="font-semibold">Research stopped</p><p className="text-sm text-muted">{data.research.error?.message ?? "Please try again."}</p>{data.research.error?.retryable && <button className="mt-3 rounded-full bg-ink px-4 py-2 text-sm text-cream" onClick={() => { setActive(true); void act("start"); }}>Retry</button>}</div>}
      {error && <p role="alert" className="mt-3 text-sm text-coral">{error}</p>}
      {!data.entitlement.founderPass && (result || data.entitlement.freeResearchUsed) && <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-sand/60 p-4"><div><p className="font-semibold">See the full opportunity picture</p><p className="text-sm text-muted">Founder Pass unlocks all details, market intelligence, tracker, export and five full research runs.</p></div><UpgradeButton analysisId={analysisId} /></div>}
      {data.entitlement.founderPass && <p className="mt-4 text-xs text-muted">{data.entitlement.credits} research credits left · one credit per new analysis</p>}
    </section>
    {result && <>
      {result.completeness === "partial" && <p className="rounded-xl border border-sun bg-sun-soft p-4 text-sm">This research is partial. Some sources could not be checked; use the evidence and limitations below before acting.</p>}
      <div role="tablist" aria-label="Opportunity type" className="flex gap-2 overflow-x-auto pb-1">{TABS.map((key) => <button key={key} role="tab" aria-selected={track === key} onClick={() => setTrack(key)} className={`shrink-0 rounded-full px-4 py-2.5 text-sm font-semibold ${track === key ? "bg-ink text-cream" : "border border-sand-deep bg-white"}`}>{TRACK_LABELS[key]} <span className="opacity-70">{result.opportunities.filter((item) => item.track === key).length}</span></button>)}</div>
      {items.length ? <div className="grid gap-4 xl:grid-cols-2">{items.map((item) => <article key={item.id} className="flex flex-col rounded-[1.4rem] border border-sand-deep bg-white p-5 shadow-tile sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-sun-soft px-3 py-1 text-xs font-bold">{LABEL_TEXT[item.label]}</span><span className="text-xs text-muted">{item.demand?.buyingIntent === "stated" ? "Intent stated" : "Buying intent unverified"}</span></div><h3 className="mt-4 font-display text-xl font-bold">{item.subject.name}</h3><p className="mt-2 text-sm leading-relaxed text-muted">{item.summary}</p><p className="mt-3 text-xs text-muted">Evidence: {item.evidence.length} verified {item.evidence.length === 1 ? "source" : "sources"} · {item.compatibility === "direct" ? "Direct capability match" : "Partial capability match"}</p><p className="mt-4 text-sm"><strong>Why it matters:</strong> {item.fitExplanation}</p><p className="mt-3 text-sm"><strong>Next:</strong> {item.action.summary}</p><div className="mt-auto flex items-center justify-between gap-3 pt-5"><button className="font-semibold text-sm underline decoration-sun decoration-2 underline-offset-4" onClick={() => { setSelected(item); setDraft(item.messageDraft ?? ""); }}>See evidence & next step</button><a href={item.evidence[0]?.url} target="_blank" rel="noopener noreferrer" aria-label={`Open source for ${item.subject.name}`}><ArrowUpRight className="size-4" /></a></div></article>)}</div> : <div className="rounded-xl border border-sand-deep bg-white p-7"><Search className="size-6 text-scribble"/><h3 className="mt-3 font-display text-xl font-bold">No verified {TRACK_LABELS[track].toLowerCase()} yet</h3><p className="mt-1 text-sm text-muted">We did not find evidence strong enough to recommend an action in this track. Check another tab or review your product positioning.</p></div>}
      {data.entitlement.founderPass && <button className="inline-flex items-center gap-2 text-sm font-semibold underline" onClick={() => { const blob = new Blob([opportunitiesCsv(result.opportunities)], { type: "text/csv;charset=utf-8" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "firstfold-opportunities.csv"; link.click(); URL.revokeObjectURL(link.href); }}><Download className="size-4"/> Export CSV</button>}
    </>}
    <Drawer open={!!selected} onClose={() => setSelected(null)} title={selected?.subject.name ?? "Opportunity"} description={selected ? LABEL_TEXT[selected.label] : undefined}>{selected && <div className="space-y-5 overflow-y-auto p-5 text-sm"><p>{selected.summary}</p><section><h3 className="font-bold">Evidence</h3>{selected.evidence.map((e) => <blockquote key={`${e.url}:${e.excerpt}`} className="mt-2 rounded-xl border-l-4 border-sun bg-white p-4">“{e.excerpt}”<a className="mt-2 flex items-center gap-1 text-xs underline" href={e.url} target="_blank" rel="noopener noreferrer">Source · {e.publishedAt?.slice(0,10) ?? "date unknown"}<ArrowUpRight className="size-3"/></a></blockquote>)}</section><p><strong>Product fit:</strong> {selected.compatibility === "direct" ? "Direct workflow fit" : "Partial workflow fit"} · {selected.matchedCapabilities.join(", ") || "Capability match needs checking"}</p><p><strong>Buying intent:</strong> {selected.demand?.buyingIntent === "stated" ? "Stated in source" : "Not verified"}</p><p><strong>Uncertain:</strong> {selected.uncertainties.join(" ")}</p>{selected.account?.contactRoute && <p><strong>Published route:</strong> {selected.account.contactRoute.value}<br/><span className="text-muted">Check that this route welcomes product proposals before contacting.</span></p>}<p><strong>Next action:</strong> {selected.action.summary}</p>{data.entitlement.founderPass ? <><label className="block font-semibold">Editable outreach draft<textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1200} rows={7} className="mt-2 w-full rounded-xl border border-sand-deep bg-white p-3 font-normal" /></label><div className="flex flex-wrap gap-2"><button className="rounded-full bg-ink px-4 py-2 text-cream" onClick={() => void saveItem(analysisId, selected, draft, "saved", setError)}> <Bookmark className="mr-1 inline size-4"/>Save to tracker</button><button className="rounded-full border border-sand-deep px-4 py-2" onClick={() => void saveItem(analysisId, selected, draft, "dismissed", setError)}>Dismiss</button></div></> : <UpgradeButton analysisId={analysisId} label="Unlock details and drafts · $19" />}</div>}</Drawer>
  </div>;
}

function phaseLabel(phase: string) { return ({ strategy: "Understanding your market", plan: "Choosing focused searches", search: "Finding public sources", triage: "Screening matches", read: "Checking original pages", assess: "Verifying opportunities", done: "Research complete" } as Record<string,string>)[phase] ?? "Researching"; }
export async function saveItem(id: string, item: Opportunity, draft: string, status: "saved" | "dismissed", setError: (message: string) => void) {
  const response = await fetch(`/api/analyses/${id}/tracker`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ opportunityId: item.id, status, notes: "", draft }) });
  if (!response.ok) { const body = await response.json(); setError(body?.error?.message ?? "Could not save opportunity"); }
}
