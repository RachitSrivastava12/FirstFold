import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowUpRight, Compass, Globe2, Loader2, Users } from "lucide-react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { ResearchDeeper } from "@/components/workspace/research-deeper";
import { researchDeeperState } from "@/lib/workspace/research-deeper-state";
import { PaymentStatus } from "@/components/workspace/payment-status";
import { SignInPrompt } from "@/components/auth/sign-in-prompt";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { requireWorkspace } from "@/lib/server/workspace";
import { loadResearchContext } from "@/lib/server/workspace-research";
import { PHASE_LABELS } from "@/lib/server/opportunities/pipeline";
import { strategyBuyerModel, type Opportunity, type OpportunityResearch } from "@/lib/intelligence/opportunities";
import { CATEGORY_LABELS, countBy, nextStep } from "@/lib/workspace/opportunity-categories";
import { researchAllowance } from "@/lib/workspace/allowance";
import { lowerFirst } from "@/lib/utils";

export const metadata: Metadata = { title: "Overview" };

export default function Page({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} searchParams={searchParams} /></Suspense>;
}

type Move = { eyebrow: string; title: string; body: string; href: string; cta: string; basis: "research" | "website" | "none" };

/** The customer segment most of these prospects were found under, from the plan that found them. */
function topSegment(result: OpportunityResearch, items: Opportunity[]): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    const segment = result.plan.find((query) => query.query === item.discoveredVia.query && query.track === item.discoveredVia.track)?.segment;
    const name = result.strategy.segments.find((entry) => entry.id === segment)?.name;
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function Content({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const { payload, tracked, hints, signedIn } = await loadResearchContext(snapshot);
  const { research, entitlement: access, restricted, workspace } = payload;
  const result = research?.result ?? null;
  const running = research?.status === "queued" || research?.status === "running";
  const competitors = result?.competitors ?? research?.live?.competitors ?? [];
  const pain = result?.market?.painPoints[0] ?? null;
  const fix = snapshot.website?.fixes[0] ?? null;
  const health = snapshot.website?.health ?? [];
  const needsAttention = health.filter((item) => item.status === "needs_attention").length;
  const clear = health.filter((item) => item.status === "clear").length;
  const active = tracked.filter((item) => item.status !== "dismissed");
  const customers = tracked.filter((item) => item.status === "customer").length;
  const name = hints.productName;
  const base = `/analyse/${snapshot.id}`;
  const allowance = researchAllowance(access, workspace);
  const canResearch = allowance.canStart;
  const query = await searchParams;
  const checkout = typeof query.checkout === "string" ? query.checkout : undefined;
  // Dodo appends payment_id and status to the return URL. Both are lookup hints only.
  const returnedPayment = typeof query.payment_id === "string" ? query.payment_id : null;
  const prospects = result?.opportunities.filter((item) => item.track === "customers") ?? [];
  const asking = result?.opportunities.filter((item) => item.track === "demand") ?? [];
  const startLabel = access.founderPass ? "Start included research" : "Start free research";

  // One next move, chosen by what is verified: research findings beat website tweaks.
  let move: Move;
  if (!signedIn) {
    move = { eyebrow: "Your next customer move", title: `Find who actually buys ${name}`, body: "Sign in to research named companies and people who fit your buyer, with a source for every claim. Your website review stays here.", href: `/signin?next=${encodeURIComponent(`${base}/opportunities`)}`, cta: "Sign in to start research", basis: "none" };
  } else if (result && (prospects.length || asking.length)) {
    const lead = asking[0] ?? prospects[0];
    const segment = topSegment(result, prospects);
    // The synthesis headline can rest on one anecdote; several named prospects in one segment outrank it.
    const primary = prospects.length >= 3 && segment ? null : result.market?.primaryMove ?? null;
    const countLine = prospects.length
      ? `${prospects.length} ${prospects.length === 1 ? "company matches" : "companies match"} ${name}’s likely buyer${asking.length ? `, and ${asking.length} ${asking.length === 1 ? "person is" : "people are"} asking about the problem` : ""}.`
      : `${asking.length} ${asking.length === 1 ? "person is" : "people are"} asking about a problem ${name} solves.`;
    move = {
      eyebrow: "Your next customer move",
      title: primary?.title ?? (asking.length ? "Answer the people already asking" : segment ? `Start conversations with ${lowerFirst(segment)}` : `Start conversations with your ${prospects.length} best-fit prospects`),
      body: `${countLine} ${primary?.why ?? `Start with ${lead.subject.name}: ${lowerFirst(nextStep(lead))}`}`,
      href: `${base}/opportunities`,
      cta: prospects.length ? `Review ${prospects.length + asking.length} leads` : "Review who’s asking",
      basis: "research",
    };
  } else if (running && (research?.live?.findings.length ?? 0) > 0) {
    // Verified while the run continues: worth acting on now, though the list can still grow.
    const found = research!.live!.findings;
    const lead = found.find((item) => item.track === "demand") ?? found[0];
    move = { eyebrow: "Verified so far · research still running", title: `Start with ${lead.subject.name}`, body: `${found.length} ${found.length === 1 ? "lead has" : "leads have"} passed every evidence check so far. ${nextStep(lead)}`, href: `${base}/opportunities`, cta: `See ${found.length === 1 ? "the lead" : `${found.length} leads`}`, basis: "research" };
  } else if (running) {
    move = { eyebrow: "Research in progress", title: `${PHASE_LABELS[research!.phase]}…`, body: `${competitors.length ? `${competitors.length} ${competitors.length === 1 ? "competitor" : "competitors"} confirmed on their own sites so far. ` : ""}Research runs on our servers and keeps going if you leave. Findings appear as they’re verified.`, href: `${base}/opportunities`, cta: "Watch progress", basis: "none" };
  } else if (result && pain) {
    move = { eyebrow: "Strongest market signal", title: pain.problem, body: `${pain.frequency === "repeated" ? `Raised by ${pain.independentSources} independent sources.` : "One source so far: an anecdote, not a pattern."} No lead was strong enough to recommend, so test this problem with your buyers first.`, href: `${base}/intelligence`, cta: "See the sources", basis: "research" };
  } else if (!research && canResearch) {
    move = { eyebrow: "Your next customer move", title: `Find who actually buys ${name}`, body: "Research checks your competitors on their own sites, then looks for named companies and people who fit your buyer, with a source for every claim. Takes a few minutes; findings appear as they’re verified.", href: `${base}/opportunities`, cta: startLabel, basis: "none" };
  } else if (fix) {
    move = { eyebrow: "From your website review", title: fix.title, body: result ? "Research found nothing strong enough to recommend this time, so the clearest next step is on your own site." : fix.suggestion, href: `${base}/website`, cta: "Open website review", basis: "website" };
  } else {
    move = { eyebrow: "Next step", title: "Review how your homepage explains the product", body: "The website review shows what a first-time visitor sees.", href: `${base}/website`, cta: "Open website review", basis: "website" };
  }

  const counts = result ? countBy(result.opportunities) : null;
  const visibleTotal = result ? result.opportunities.length + restricted.opportunities : null;
  const researchLabel = !research ? "Not started" : running ? "In progress" : research.status === "failed" ? "Stopped" : "Complete";
  const creditLabel = signedIn ? allowance.label : "Sign in to research";

  return (
    <>
      <WorkspaceHeader
        slug="overview"
        websiteUrl={snapshot.normalizedUrl}
        domain={snapshot.domain}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-sun-soft px-3 py-1.5 text-xs font-bold text-ink">{!signedIn ? "Not signed in" : access.founderPass ? `Founder Pass · ${creditLabel}` : `Explorer · ${creditLabel}`}</span>
            {/* After the first run: a full new pass, optionally steered. The first run starts from Opportunities. */}
            {signedIn && research && !running && <ResearchDeeper analysisId={snapshot.id} state={researchDeeperState(payload)} page="overview" productName={name} variant="secondary" />}
          </div>
        }
      />
      <div className="workspace-container space-y-7 py-7 sm:py-9">
        {signedIn && checkout === "return" && (returnedPayment || !access.founderPass) && <PaymentStatus analysisId={snapshot.id} paymentId={returnedPayment} />}
        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(16rem,1fr)]">
          <div className="border-l-4 border-sun bg-ink p-6 text-cream sm:p-8">
            <p className="flex items-center gap-2 font-hand text-xl text-sun">{running && move.basis === "none" && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}{move.eyebrow}</p>
            <h3 className="mt-2 max-w-xl font-display text-2xl leading-tight font-bold sm:text-3xl">{move.title}</h3>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-cream/70">{move.body}</p>
            <Link href={move.href} className="mt-5 inline-flex items-center gap-2 rounded-full bg-sun px-4 py-2.5 text-sm font-bold text-ink hover:bg-white">{move.cta}<ArrowUpRight aria-hidden="true" className="size-4" /></Link>
            {move.basis !== "none" && <p className="mt-4 text-xs text-cream/50">{move.basis === "research" ? "From this workspace’s research. Every lead links to its source." : "From your own website only, not market research."}</p>}
          </div>
          <div className="flex flex-col border-t-2 border-ink bg-white p-5 shadow-tile">
            {result ? (
              <>
                <p className="font-mono text-xs tracking-wider text-scribble uppercase">Who buys · from research</p>
                <p className="mt-3 font-display text-xl font-bold">{strategyBuyerModel(result.strategy)}</p>
                <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-muted">Buyer: {result.strategy.buyer}.{result.strategy.workflows[0] ? ` Main workflow: ${result.strategy.workflows[0]}.` : ""}</p>
                {result.strategy.segments.length > 0 && (
                  <div className="mt-4 border-t border-sand-deep pt-3">
                    <p className="font-mono text-xs tracking-wider text-scribble uppercase">Segments researched</p>
                    <ul className="mt-2 space-y-1 text-sm">
                      {result.strategy.segments.slice(0, 3).map((item) => <li key={item.id} className="flex gap-2"><span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-sun" />{item.name}</li>)}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="font-mono text-xs tracking-wider text-scribble uppercase">What {name} does</dt>
                  <dd className="mt-1 line-clamp-3 leading-relaxed">{snapshot.profile?.valueProposition.value ?? snapshot.profile?.description.value ?? "Your pages don’t state a clear product promise yet."}</dd>
                </div>
                {hints.segments[0] && (
                  <div>
                    <dt className="font-mono text-xs tracking-wider text-scribble uppercase">Likely first customers</dt>
                    <dd className="mt-1 leading-relaxed"><strong>{hints.segments[0].name}</strong> <span className="line-clamp-2 text-muted">{hints.segments[0].why}</span></dd>
                  </div>
                )}
                {fix && move.basis !== "website" && (
                  <div>
                    <dt className="font-mono text-xs tracking-wider text-scribble uppercase">Fix first on your site</dt>
                    <dd className="mt-1 leading-relaxed"><Link href={`${base}/website`} className="font-semibold underline decoration-sun decoration-2 underline-offset-4">{fix.title}</Link></dd>
                  </div>
                )}
              </dl>
            )}
            <p className="mt-auto pt-5 text-xs text-muted">{result ? "Inferred from your site and checked against public sources." : "From your own pages: hypotheses until research checks them."}</p>
          </div>
        </section>

        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y border-sand-deep py-5 sm:grid-cols-5">
          <Metric label="Leads found" value={visibleTotal === null ? "—" : String(visibleTotal)} />
          <Metric label="Competitors verified" value={research ? String(competitors.length) : "—"} />
          <Metric label="Pain points" value={result?.market ? String(result.market.painPoints.length + restricted.painPoints) : "—"} />
          <Metric label="In your tracker" value={String(active.length)} />
          <Metric label="Research" value={researchLabel} />
        </dl>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="border-t-2 border-sun pt-4">
            <div className="flex items-center gap-2"><Users aria-hidden="true" className="size-4" /><h3 className="font-display text-lg font-bold">Customer discovery</h3></div>
            {counts ? (
              <ul className="mt-3 space-y-1 text-sm text-muted">
                {(Object.keys(counts) as Array<keyof typeof counts>).filter((key) => counts[key] > 0).map((key) => <li key={key}><strong className="text-ink tabular-nums">{counts[key]}</strong> {CATEGORY_LABELS[key].toLowerCase()}</li>)}
                {result!.opportunities.length === 0 && <li>No opportunity met the evidence bar in this run.</li>}
                {restricted.opportunities > 0 && <li>+{restricted.opportunities} more with Founder Pass</li>}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">{running ? `${research!.live?.findings.length ? `${research!.live.findings.length} verified so far · ` : ""}${research!.progress.queriesRun} searches run, ${research!.progress.sourcesFound} sources found.` : "Not researched yet. Website segments are hypotheses until research checks them."}</p>
            )}
            <p className="mt-2 text-sm">{active.length ? `${active.length} tracked · ${customers} marked customer` : "Nothing saved yet."}</p>
            <div className="mt-3 flex gap-4 text-sm font-bold">
              <Link href={`${base}/opportunities`} className="inline-flex min-h-10 items-center underline decoration-sun decoration-2 underline-offset-4">Opportunities →</Link>
              <Link href={`${base}/tracker`} className="inline-flex min-h-10 items-center underline decoration-sun decoration-2 underline-offset-4">Tracker →</Link>
            </div>
          </section>
          <section className="border-t-2 border-sun pt-4">
            <div className="flex items-center gap-2"><Compass aria-hidden="true" className="size-4" /><h3 className="font-display text-lg font-bold">Market</h3></div>
            <p className="mt-3 text-sm text-muted">{competitors.length ? `Verified alternatives: ${competitors.slice(0, 4).map((item) => item.name).join(", ")}${competitors.length > 4 ? ` and ${competitors.length - 4} more` : ""}.` : research ? "No competitor confirmed on its own site yet." : "Competitors are checked on their own sites during research."}</p>
            {pain && move.title !== pain.problem && <p className="mt-2 text-sm"><strong>Top pain point:</strong> {pain.problem}</p>}
            <Link href={`${base}/intelligence`} className="mt-1 inline-flex min-h-10 items-center text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">Market intelligence →</Link>
          </section>
          <section className="border-t-2 border-sun pt-4">
            <div className="flex items-center gap-2"><Globe2 aria-hidden="true" className="size-4" /><h3 className="font-display text-lg font-bold">Website health</h3></div>
            <p className="mt-3 text-sm text-muted">{snapshot.website ? `${clear} clear · ${needsAttention} need attention across ${health.length} checks.` : "A website assessment isn’t available for this analysis."}</p>
            {fix && move.basis !== "website" && <p className="mt-2 text-sm"><strong>Priority:</strong> {fix.title}</p>}
            <Link href={`${base}/website`} className="mt-1 inline-flex min-h-10 items-center text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">Website review →</Link>
          </section>
        </div>

        {!access.founderPass && result && (restricted.opportunities > 0 || restricted.gaps > 0 || restricted.competitorDetails) && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sand-deep bg-sun-soft/60 p-5">
            <p className="max-w-xl text-sm">
              <strong>Your research found more than Explorer shows:</strong>{" "}
              {[restricted.opportunities > 0 && `${restricted.opportunities} more opportunities`, restricted.competitorDetails && "competitor pricing and capabilities", restricted.gaps > 0 && `${restricted.gaps} market ${restricted.gaps === 1 ? "gap" : "gaps"}`].filter(Boolean).join(", ")}.
            </p>
            <UpgradeButton analysisId={snapshot.id} label="Founder Pass · $19 once" />
          </div>
        )}
        {!signedIn && <SignInPrompt next={`${base}/overview`} title="Keep this workspace" body="Sign in with Google or an email code to run research, save prospects and come back to this website later. Your website review stays public." />}
      </div>
    </>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-xs text-muted">{label}</dt>
      <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
    </div>
  );
}
