"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Bookmark, BookmarkCheck, ChevronDown, Download, Search } from "lucide-react";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { BuyerModelPicker } from "@/components/workspace/opportunities/buyer-model";
import { OpportunityDrawer } from "@/components/workspace/opportunities/opportunity-drawer";
import { ResearchProgress } from "@/components/workspace/opportunities/research-progress";
import { strategyBuyerModel, type Opportunity, type OpportunityResearch } from "@/lib/intelligence/opportunities";
import { opportunitiesCsv } from "@/lib/opportunities-csv";
import type { OpportunityView } from "@/lib/server/opportunities/pipeline";
import type { OpportunityPayload } from "@/lib/server/opportunity-access";
import { CATEGORY_HINTS, CATEGORY_LABELS, categoryOf, countBy, emptyReason, fitAndIntent, nextStep, visibleCategories, type Category } from "@/lib/workspace/opportunity-categories";
import { researchAllowance } from "@/lib/workspace/allowance";
import { credits, formatAvailableAt } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";

export type WebsiteHints = {
  productName: string;
  audience: string | null;
  segments: Array<{ name: string; why: string }>;
  fix: { title: string; suggestion: string } | null;
  customerType: string | null;
};

const POLL_MS = 4_000;
const STALE_MS = 45_000;

export function OpportunityExperience({
  analysisId,
  initial,
  hints,
  savedIds,
  checkoutCancelled = false,
}: {
  analysisId: string;
  initial: OpportunityPayload;
  hints: WebsiteHints;
  savedIds: string[];
  checkoutCancelled?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Opportunity | null>(null);
  const [saved, setSaved] = useState(() => new Set(savedIds));
  const router = useRouter();
  const url = `/api/analyses/${analysisId}/opportunities`;
  const lastNudge = useRef(0);
  const [now, setNow] = useState<number | null>(null);

  const post = useCallback(async (action: "start" | "advance" | "refresh") => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Research could not start");
      setData(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Research could not start");
    } finally {
      setBusy(false);
    }
  }, [url]);

  const status = data.research?.status;
  const running = status === "queued" || status === "running";

  // Research runs on the server. This page only reads it, and nudges a run
  // that no worker has touched for a while (e.g. after a deployment).
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok || cancelled) return;
        const body: OpportunityPayload = await response.json();
        if (cancelled) return;
        setData(body);
        setNow(Date.now());
        const research = body.research;
        const stale = research && !research.working && (research.status === "queued" || research.status === "running") && Date.now() - Date.parse(research.updatedAt) > STALE_MS;
        if (stale && Date.now() - lastNudge.current > STALE_MS) {
          lastNudge.current = Date.now();
          void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "advance" }) }).catch(() => {});
        }
      } catch {
        /* the next tick tries again */
      }
    };
    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, url]);

  const result: OpportunityResearch | null = data.research?.result ?? null;
  const { entitlement, restricted } = data;
  const allowance = researchAllowance(entitlement, data.workspace ?? null);
  const creditBar = <CreditBar analysisId={analysisId} allowance={allowance} founderPass={entitlement.founderPass} creditsLeft={entitlement.refreshesRemaining} busy={busy} onRun={() => void post("refresh")} />;

  return (
    <div className="workspace-container space-y-7 py-7 sm:py-9">
      {checkoutCancelled && <p role="status" className="rounded-xl border border-sand-deep bg-white p-4 text-sm">Checkout was cancelled. Nothing was charged, and your research is still here.</p>}

      {!data.research && (
        <StartPanel
          analysisId={analysisId}
          hints={hints}
          entitlement={entitlement}
          allowance={allowance}
          busy={busy}
          onStart={() => void post("start")}
        />
      )}

      {data.research && running && <ResearchProgress analysisId={analysisId} view={data.research} hints={hints} now={now} />}

      {data.research && running && <LiveFindings view={data.research} onOpen={setSelected} />}

      {data.research?.status === "failed" && (
        <section className="border-l-4 border-coral bg-white p-6 shadow-tile">
          <p className="font-mono text-xs tracking-wider text-coral uppercase">Research stopped</p>
          <h2 className="mt-2 font-display text-2xl font-bold">{data.research.error?.title ?? "Research didn’t finish"}</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">{data.research.error?.message ?? "Please try again."} A run that fails is returned to your allowance automatically.</p>
          {data.research.error?.retryable !== false && (
            <button type="button" disabled={busy} className="mt-4 rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-cream disabled:opacity-50" onClick={() => void post("start")}>
              {busy ? "Restarting…" : "Try again"}
            </button>
          )}
        </section>
      )}

      {error && <p role="alert" className="rounded-xl border border-coral/40 bg-white p-4 text-sm text-coral">{error}</p>}

      {/* Founder Pass: the re-run control sits above the results. Explorer: results come first; the upgrade note follows them. */}
      {result && !running && entitlement.founderPass && creditBar}

      {result && (
        <Results
          analysisId={analysisId}
          result={result}
          founderPass={entitlement.founderPass}
          hidden={restricted.opportunities}
          saved={saved}
          onOpen={setSelected}
          onSaved={(id) => {
            setSaved((current) => new Set(current).add(id));
            // Drops cached copies of other workspace pages (staleTimes) so the Tracker shows this save.
            router.refresh();
          }}
        />
      )}

      {result && !running && !entitlement.founderPass && creditBar}

      <OpportunityDrawer
        analysisId={analysisId}
        item={selected}
        productName={hints.productName}
        saved={selected ? saved.has(selected.id) : false}
        onClose={() => setSelected(null)}
        onSaved={(id, status) => {
          setSaved((current) => {
            const next = new Set(current);
            if (status === "dismissed") next.delete(id);
            else next.add(id);
            return next;
          });
          router.refresh();
        }}
        founderPass={entitlement.founderPass}
        live={running && !result?.opportunities.some((item) => item.id === selected?.id)}
      />
    </div>
  );
}

function StartPanel({ analysisId, hints, entitlement, allowance, busy, onStart }: { analysisId: string; hints: WebsiteHints; entitlement: OpportunityPayload["entitlement"]; allowance: ReturnType<typeof researchAllowance>; busy: boolean; onStart: () => void }) {
  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,1fr)]">
      <div className="border-l-4 border-sun bg-white p-6 shadow-tile sm:p-8">
        <p className="font-hand text-xl text-scribble">Find your first customers</p>
        <h2 className="mt-1 max-w-2xl font-display text-3xl leading-tight font-bold tracking-tight">Who actually buys {hints.productName}?</h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          Research looks for named people and companies who match your buyer, and keeps those who asked for something like this apart from those who only fit. Confirm or correct who pays, then start.
        </p>
        <BuyerModelPicker analysisId={analysisId} initial={hints.customerType} />
        <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-sand-deep pt-5">
          {allowance.canStart ? (
            <button type="button" disabled={busy} onClick={onStart} className="rounded-full bg-ink px-6 py-3 text-sm font-bold text-cream transition-transform active:scale-[0.98] disabled:opacity-50">
              {busy ? "Starting research…" : entitlement.founderPass ? "Start included research" : "Start free research"}
            </button>
          ) : allowance.locked ? (
            entitlement.founderPass ? null : <UpgradeButton analysisId={analysisId} label="Unlock 5 workspaces · $19" />
          ) : entitlement.founderPass ? (
            // Founder Pass never sees a purchase prompt: a used included run means research costs one credit.
            allowance.canRefresh ? (
              <button type="button" disabled={busy} onClick={onStart} className="rounded-full bg-ink px-6 py-3 text-sm font-bold text-cream transition-transform active:scale-[0.98] disabled:opacity-50">
                {busy ? "Starting research…" : "Run research · 1 credit"}
              </button>
            ) : null
          ) : (
            <UpgradeButton analysisId={analysisId} label="Get Founder Pass · $19" />
          )}
          <p className="max-w-sm text-xs leading-relaxed text-muted">
            {allowance.locked
              ? entitlement.founderPass
                ? "This workspace is locked: you’re using all five Founder Pass workspaces. It stays readable."
                : "This workspace is locked: Explorer includes one workspace. It stays readable."
              : allowance.canStart
                ? "Your first research run is included with this workspace and uses no credits. It takes a few minutes, shows findings as they’re verified, and keeps running if you close the tab."
                : entitlement.founderPass
                  ? allowance.canRefresh
                    ? `This workspace’s included run has been used. Running research again uses one of your ${credits(entitlement.refreshesRemaining)}.`
                    : allowance.refreshAt
                      ? "This workspace was researched in the last 24 hours. You can run research again after the cooldown."
                      : "You’ve used all your research credits. Existing results stay available."
                  : "Explorer’s free research run was used in another workspace. Founder Pass includes one run in each of five workspaces, plus ten research credits."}{" "}
            {allowance.canStart && "A run that fails is returned automatically."}
          </p>
        </div>
      </div>
      <aside className="border-t-2 border-ink bg-white p-5 shadow-tile">
        <p className="font-mono text-xs tracking-wider text-scribble uppercase">From your website · not yet researched</p>
        <p className="mt-3 text-sm leading-relaxed">{hints.audience ?? "Your pages don’t name a clear audience yet."}</p>
        {hints.segments.length > 0 && (
          <ul className="mt-4 space-y-3 border-t border-sand-deep pt-4">
            {hints.segments.slice(0, 3).map((segment) => (
              <li key={segment.name} className="text-sm">
                <strong>{segment.name}</strong>
                <p className="mt-0.5 line-clamp-2 text-muted">{segment.why}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-faint">These are hypotheses from your own pages. Research checks them against public evidence.</p>
      </aside>
    </section>
  );
}

const noSubscription = () => () => {};

function CreditBar({ analysisId, allowance, founderPass, creditsLeft, busy, onRun }: { analysisId: string; allowance: ReturnType<typeof researchAllowance>; founderPass: boolean; creditsLeft: number; busy: boolean; onRun: () => void }) {
  // Times are formatted after mount: they depend on the reader's clock and time zone.
  const when = useSyncExternalStore(noSubscription, () => (allowance.refreshAt ? formatAvailableAt(allowance.refreshAt) : null), () => null);
  const message = allowance.locked
    ? "This workspace is locked, so new research can’t run here. Results stay readable."
    : !founderPass
      ? "Want fresher results later? Founder Pass adds ten research credits: one credit runs new research for a workspace."
      : creditsLeft === 0
        ? "No research credits left. These results stay here."
        : allowance.refreshAt
          ? `New research available ${when ?? "within 24 hours"}. ${credits(creditsLeft)} available.`
          : `${credits(creditsLeft)} available. Reading, switching workspaces and exporting are always free.`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sand-deep bg-white px-4 py-3 text-sm">
      <p className="text-muted">{message}</p>
      {allowance.canRefresh ? (
        <button type="button" disabled={busy} onClick={onRun} className="min-h-10 rounded-full border-2 border-ink px-4 text-sm font-bold hover:bg-sand disabled:opacity-50">
          {busy ? "Starting…" : "Run new research · Uses 1 credit"}
        </button>
      ) : !founderPass && !allowance.locked ? (
        <UpgradeButton analysisId={analysisId} label="Founder Pass · $19" />
      ) : null}
    </div>
  );
}

function Results({ analysisId, result, founderPass, hidden, saved, onOpen, onSaved }: { analysisId: string; result: OpportunityResearch; founderPass: boolean; hidden: number; saved: Set<string>; onOpen: (item: Opportunity) => void; onSaved: (id: string) => void }) {
  const archetype = result.strategy.archetype;
  const categories = visibleCategories(result);
  const counts = countBy(result.opportunities);
  const [category, setCategory] = useState<Category>(() => categories.find((item) => counts[item] > 0) ?? categories[0] ?? "demand");
  const items = result.opportunities.filter((item) => categoryOf(item) === category);

  return (
    <>
      <section className="flex flex-wrap items-end justify-between gap-5 border-b border-sand-deep pb-5">
        <div className="max-w-2xl">
          <p className="font-mono text-xs tracking-wider text-scribble uppercase">Research complete · {new Date(result.generatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
          <h2 className="mt-2 font-display text-3xl leading-tight font-bold tracking-tight">
            {result.opportunities.length + hidden ? `${result.opportunities.length + hidden} ${result.opportunities.length + hidden === 1 ? "lead" : "leads"} worth a look` : "No lead met the evidence bar this time"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            <strong className="text-ink">{strategyBuyerModel(result.strategy)}</strong> · Buyer: {result.strategy.buyer}. Checked {result.metrics.candidatesDiscovered} sources from {result.metrics.queries} searches; {result.metrics.assessed} read in full.
          </p>
        </div>
        {founderPass && result.opportunities.length > 0 && (
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full border border-ink/20 bg-white px-4 py-2 text-sm font-semibold hover:border-ink/50"
            onClick={() => {
              const blob = new Blob([opportunitiesCsv(result.opportunities)], { type: "text/csv;charset=utf-8" });
              const link = document.createElement("a");
              link.href = URL.createObjectURL(blob);
              link.download = "firstfold-opportunities.csv";
              link.click();
              URL.revokeObjectURL(link.href);
            }}
          >
            <Download aria-hidden="true" className="size-4" /> Export CSV
          </button>
        )}
      </section>

      {result.completeness === "partial" && <p className="rounded-xl border border-sun bg-sun-soft/60 p-4 text-sm">Some sources couldn’t be checked in this run, so results may be incomplete. Each result below was still verified against its source.</p>}

      <div role="tablist" aria-label="Opportunity categories" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {categories.map((item) => (
          <button
            key={item}
            role="tab"
            type="button"
            aria-selected={category === item}
            onClick={() => setCategory(item)}
            className={cn(
              "shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
              category === item ? "border-ink bg-ink text-cream" : "border-sand-deep bg-white text-ink hover:border-ink/40",
            )}
          >
            {CATEGORY_LABELS[item]} <span className={cn("ml-1 tabular-nums", category === item ? "text-sun" : "text-muted")}>{counts[item]}</span>
          </button>
        ))}
      </div>
      <p className="-mt-3 text-xs text-muted">{CATEGORY_HINTS[category]}</p>

      {items.length ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {items.map((item) => <OpportunityCard key={item.id} analysisId={analysisId} item={item} saved={saved.has(item.id)} onOpen={() => onOpen(item)} onSaved={() => onSaved(item.id)} />)}
        </div>
      ) : (
        <div className="flex gap-4 rounded-xl border border-dashed border-sand-deep bg-white/60 p-6">
          <Search aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-scribble" />
          <div>
            <h3 className="font-display text-lg font-bold">Nothing strong enough to recommend here yet</h3>
            <p className="mt-1 max-w-xl text-sm text-muted">{emptyReason(category, archetype)}</p>
            <p className="mt-2 max-w-xl text-sm text-muted">This is a sample of public sources, not proof that no {category === "customers" ? "buyers" : category === "demand" ? "demand" : "channels"} exist. Next: start from the experiments in Market Intelligence, which build on what this research did find.</p>
          </div>
        </div>
      )}

      {!founderPass && hidden > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-ink p-5 text-cream sm:p-6">
          <div className="max-w-xl">
            <p className="font-display text-xl font-bold">{hidden} more verified {hidden === 1 ? "opportunity" : "opportunities"} from this research</p>
            <p className="mt-1 text-sm text-cream/70">Founder Pass opens every result with its evidence and draft, full competitor pricing, market gaps, CSV export, five workspaces and ten research credits. $19 once.</p>
          </div>
          <UpgradeButton analysisId={analysisId} label="See all results · $19" tone="light" />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Link href={`/analyse/${analysisId}/intelligence`} className="group flex items-center justify-between rounded-xl border border-sand-deep bg-white p-5 hover:border-ink/40">
          <span>
            <span className="block font-display text-lg font-bold">Competitors and pain points</span>
            <span className="text-sm text-muted">{plural(result.competitors.length, "verified alternative")} · {plural(result.market?.painPoints.length ?? 0, "pain point")} from this research</span>
          </span>
          <ArrowUpRight aria-hidden="true" className="size-5 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link href={`/analyse/${analysisId}/tracker`} className="group flex items-center justify-between rounded-xl border border-sand-deep bg-white p-5 hover:border-ink/40">
          <span>
            <span className="block font-display text-lg font-bold">Your tracker</span>
            <span className="text-sm text-muted">{saved.size} saved · notes, drafts and statuses</span>
          </span>
          <ArrowUpRight aria-hidden="true" className="size-5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      <Methodology result={result} />
    </>
  );
}

/**
 * Findings that already passed every evidence rule while the run continues.
 * Each opens with its full evidence; saving waits for the final result, which
 * may add, re-rank or merge entries.
 */
function LiveFindings({ view, onOpen }: { view: OpportunityView; onOpen: (item: Opportunity) => void }) {
  const findings = view.live?.findings ?? [];
  const pain = view.live?.pain ?? [];
  if (findings.length === 0 && pain.length === 0) return null;
  return (
    <section aria-labelledby="live-findings" className="space-y-4">
      <div>
        <h2 id="live-findings" className="font-display text-2xl font-bold">Verified so far</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          {findings.length > 0
            ? `${findings.length === 1 ? "1 lead has" : `${findings.length} leads have`} passed every evidence check. Research is still running, so this list can grow or be re-ranked; you can save leads when it finishes.`
            : "No lead has passed every evidence check yet. These problem reports are verified quotes; leads appear here as soon as one qualifies."}
        </p>
      </div>
      {findings.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {findings.map((item) => <OpportunityCard key={item.id} analysisId="" item={item} saved={false} live onOpen={() => onOpen(item)} onSaved={() => undefined} />)}
        </div>
      )}
      {pain.length > 0 && (
        <div className="bg-white p-5 shadow-tile">
          <p className="font-mono text-xs tracking-wider text-scribble uppercase">Problems people describe · pain, not buying demand</p>
          <ul className="mt-3 space-y-3">
            {pain.slice(0, 3).map((item) => (
              <li key={item.key} className="text-sm">
                <q className="italic">{item.excerpt}</q>{" "}
                <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-muted underline underline-offset-2">{hostOf(item.url)}</a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function OpportunityCard({ analysisId, item, saved, live = false, onOpen, onSaved }: { analysisId: string; item: Opportunity; saved: boolean; live?: boolean; onOpen: () => void; onSaved: () => void }) {
  const evidence = item.evidence[0];
  const { fit, intent, tone } = fitAndIntent(item);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");
  const [note, setNote] = useState("");
  const why = item.account?.workflow ?? item.summary;

  async function quickSave() {
    setSaving("saving");
    setNote("");
    const response = await fetch(`/api/analyses/${analysisId}/tracker`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId: item.id, status: "saved", notes: "", draft: item.messageDraft ?? "" }),
    }).catch(() => null);
    if (response?.ok) {
      setSaving("idle");
      onSaved();
      return;
    }
    const body = await response?.json().catch(() => null);
    setSaving("error");
    setNote(body?.error?.message ?? "Couldn’t save. Try again.");
  }

  return (
    <article className="flex flex-col border border-sand-deep bg-white p-5 shadow-tile transition-[border-color] duration-200 hover:border-ink/30 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-xl leading-snug font-bold break-words">{item.subject.name}</h3>
          {item.prospect?.description && <p className="mt-0.5 line-clamp-1 text-sm text-muted">{item.prospect.description}</p>}
        </div>
        {saved && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-leaf"><BookmarkCheck aria-hidden="true" className="size-3.5" />Saved</span>}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
        <span className={cn("rounded-full px-2.5 py-1", tone === "asked" ? "bg-leaf-soft" : "bg-sun-soft")}>{fit}</span>
        <span className="text-muted">{intent}</span>
      </p>
      <p className="mt-3 line-clamp-2 text-sm leading-relaxed"><span className="sr-only">Why they might need it: </span>{why}</p>
      <p className="mt-3 border-l-2 border-sun pl-3 text-sm font-semibold leading-snug">{nextStep(item)}</p>
      <WhoToApproach item={item} />
      <div className="mt-auto pt-4">
        {evidence && (
          <a href={evidence.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 max-w-full items-center gap-1 text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">
            <span className="truncate">Source: {hostOf(evidence.url)}</span> <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" /><span className="sr-only">(opens the source in a new tab)</span>
          </a>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpen} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-bold text-cream hover:bg-ink/85">
            {item.messageDraft ? "Evidence & draft" : "See evidence"}
          </button>
          {!saved && !live && (
            <button type="button" onClick={() => void quickSave()} disabled={saving === "saving"} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-ink/20 px-4 text-sm font-semibold hover:border-ink/50 disabled:opacity-60">
              <Bookmark aria-hidden="true" className="size-4" />{saving === "saving" ? "Saving…" : "Save"}
            </button>
          )}
        </div>
      </div>
      {note && <p role="alert" className="mt-2 text-xs text-coral">{note}</p>}
    </article>
  );
}

function Methodology({ result }: { result: OpportunityResearch }) {
  const rejected = Object.values(result.metrics.rejectionReasons).reduce((sum, value) => sum + (value ?? 0), 0);
  return (
    <details className="group rounded-xl border border-sand-deep bg-white/70 p-5 text-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
        How this research worked, and what it couldn’t check
        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4 grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="font-bold">Funnel</h3>
          <p className="mt-1 text-muted">{result.metrics.queries} searches → {result.metrics.candidatesDiscovered} sources → {result.metrics.assessed} read and assessed → {result.metrics.qualifiedOpportunities} qualified. {rejected} candidates were rejected with a recorded reason (competitors, vendors, articles, stale or unverifiable).</p>
          <h3 className="mt-4 font-bold">Sources used</h3>
          <ul className="mt-1 space-y-1 text-muted">
            {result.strategy.sources.filter((source) => source.tracks.length).map((source) => <li key={source.provider}>{source.reason}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="font-bold">Limitations</h3>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-muted">
            {(result.limitations.length ? result.limitations : ["None recorded."]).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </div>
    </details>
  );
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}

/** A named person from their own site when one was verified; otherwise the role to look for. */
function WhoToApproach({ item }: { item: Opportunity }) {
  const person = item.prospect?.people[0];
  if (person) {
    return (
      <p className="mt-2 text-xs text-muted">
        Named on their site: <span className="font-semibold text-ink">{person.name}</span>{person.role ? `, ${person.role}` : ""}
      </p>
    );
  }
  const role = item.account?.decisionMakerRole;
  return role ? <p className="mt-2 text-xs text-muted">Ask for: <span className="font-semibold text-ink">{role}</span> (no one named publicly)</p> : null;
}
