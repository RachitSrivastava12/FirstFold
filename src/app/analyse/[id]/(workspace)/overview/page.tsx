import Link from "next/link";
import { Suspense } from "react";
import { ArrowUpRight, Compass, Globe2, Loader2, Users } from "lucide-react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { PaymentStatus } from "@/components/workspace/payment-status";
import { SignInPrompt } from "@/components/auth/sign-in-prompt";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { requireWorkspace } from "@/lib/server/workspace";
import { loadResearchContext } from "@/lib/server/workspace-research";
import { PHASE_LABELS } from "@/lib/server/opportunities/pipeline";
import { strategyBuyerModel } from "@/lib/intelligence/opportunities";
import { CATEGORY_LABELS, countBy } from "@/lib/workspace/opportunity-categories";
import { formatDate } from "@/lib/workspace/format";
import { researchAllowance } from "@/lib/workspace/allowance";

export default function Page({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} searchParams={searchParams} /></Suspense>;
}

type Move = { eyebrow: string; title: string; body: string; href: string; cta: string; kind: "research" | "website" };

async function Content({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const { payload, tracked, hints, signedIn } = await loadResearchContext(snapshot);
  const { research, entitlement: access, restricted, workspace } = payload;
  const result = research?.result ?? null;
  const running = research?.status === "queued" || research?.status === "running";
  const competitors = result?.competitors ?? research?.live?.competitors ?? [];
  const pain = result?.market?.painPoints[0] ?? null;
  const first = result?.opportunities[0] ?? null;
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

  // One next move, chosen by what is verified: research findings beat website tweaks.
  let move: Move;
  if (!signedIn) {
    move = { eyebrow: "Your next customer move", title: `Find who actually buys ${name}, and where they talk about it`, body: "Sign in to run customer research for this website. Your website review stays here, and anything you’ve done so far moves into your account.", href: `/signin?next=${encodeURIComponent(`${base}/opportunities`)}`, cta: "Sign in to start research", kind: "research" };
  } else if (first) {
    move = { eyebrow: "Your next customer move", title: first.action.summary, body: `${first.subject.name}: ${first.summary} ${first.track === "demand" ? (first.demand?.buyingIntent === "stated" ? "Buying intent is stated in the source." : "Buying intent isn’t stated.") : first.track === "customers" ? "This is a relevant workflow, not a buying signal." : ""}`, href: `${base}/opportunities`, cta: "Inspect the evidence", kind: "research" };
  } else if (running) {
    move = { eyebrow: "Research in progress", title: `${PHASE_LABELS[research!.phase]}…`, body: "Research runs on our servers and saves after every step. Findings land in Opportunities and Market Intelligence as they’re verified.", href: `${base}/opportunities`, cta: "Watch progress", kind: "research" };
  } else if (result && pain) {
    move = { eyebrow: "Strongest market signal", title: pain.problem, body: `${pain.frequency === "repeated" ? `Raised by ${pain.independentSources} independent sources.` : "One source so far: an anecdote, not a pattern."} No individual opportunity met the evidence bar, so start by testing this problem with buyers.`, href: `${base}/intelligence`, cta: "See the sources", kind: "research" };
  } else if (!research && canResearch) {
    move = { eyebrow: "Your next customer move", title: `Find who actually buys ${name}, and where they talk about it`, body: "Your free research run checks competitors on their own sites, public discussions and channels, and verifies every quote it shows you.", href: `${base}/opportunities`, cta: "Start free research", kind: "research" };
  } else if (fix) {
    move = { eyebrow: "From your website review", title: fix.suggestion, body: result ? "Research didn’t find an opportunity strong enough to recommend, so the clearest next step is on your own site." : fix.problem, href: `${base}/website`, cta: "Open website review", kind: "website" };
  } else {
    move = { eyebrow: "Next step", title: "Review how your homepage explains the product", body: "The website review shows what a first-time visitor sees.", href: `${base}/website`, cta: "Open website review", kind: "website" };
  }

  const counts = result ? countBy(result.opportunities) : null;
  const visibleTotal = result ? result.opportunities.length + restricted.opportunities : null;
  const researchLabel = !research ? "Not started" : running ? "Running" : research.status === "failed" ? "Stopped" : "Complete";
  const creditLabel = signedIn ? allowance.label : "Sign in to research";

  return (
    <>
      <WorkspaceHeader slug="overview" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
      <div className="workspace-container space-y-7 py-7 sm:py-9">
        {signedIn && checkout === "return" && (returnedPayment || !access.founderPass) && <PaymentStatus analysisId={snapshot.id} paymentId={returnedPayment} />}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-deep pb-5">
          <div>
            <p className="font-mono text-xs tracking-[0.12em] text-scribble uppercase">Founder workspace</p>
            <h2 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">{name}</h2>
            <p className="mt-1 text-sm text-muted">{snapshot.domain} · analysed {formatDate(snapshot.createdAt) ?? "date unavailable"}</p>
          </div>
          <span className="rounded-full bg-sun-soft px-3 py-1.5 text-xs font-bold">{!signedIn ? "Not signed in" : access.founderPass ? `Founder Pass · ${creditLabel}` : `Explorer · ${creditLabel}`}</span>
        </header>

        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(16rem,1fr)]">
          <div className="border-l-4 border-sun bg-ink p-6 text-cream sm:p-8">
            <p className="flex items-center gap-2 font-hand text-xl text-sun">{running && !first && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}{move.eyebrow}</p>
            <h3 className="mt-2 max-w-xl font-display text-2xl leading-tight font-bold sm:text-3xl">{move.title}</h3>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-cream/70">{move.body}</p>
            <Link href={move.href} className="mt-5 inline-flex items-center gap-2 rounded-full bg-sun px-4 py-2.5 text-sm font-bold text-ink hover:bg-white">{move.cta}<ArrowUpRight aria-hidden="true" className="size-4" /></Link>
            <p className="mt-4 text-xs text-cream/50">{move.kind === "research" ? "Based on external research with verified sources." : "Based on your own website only, not market research."}</p>
          </div>
          <div className="flex flex-col justify-between border-t-2 border-ink bg-white p-5 shadow-tile">
            <div>
              <p className="font-mono text-xs tracking-wider text-scribble uppercase">{result ? "Who buys · from research" : "What your site says"}</p>
              <p className="mt-3 font-display text-xl font-bold">{result ? strategyBuyerModel(result.strategy) : snapshot.profile?.category.value ?? "Product category unverified"}</p>
              <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-muted">{result ? `Buyer: ${result.strategy.buyer}. ${result.strategy.workflows[0] ? `Main workflow: ${result.strategy.workflows[0]}.` : ""}` : snapshot.profile?.valueProposition.value ?? snapshot.profile?.description.value ?? "The available pages did not establish a clear product promise."}</p>
            </div>
            <p className="mt-5 text-xs text-muted">{result ? "Inferred from your site and checked against public sources." : "From your pages. Product claims haven’t been independently tested."}</p>
          </div>
        </section>

        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y border-sand-deep py-5 sm:grid-cols-5">
          <Metric label="Qualified opportunities" value={visibleTotal === null ? "—" : String(visibleTotal)} />
          <Metric label="Competitors verified" value={research ? String(competitors.length) : "—"} />
          <Metric label="Pain points" value={result?.market ? String(result.market.painPoints.length + restricted.painPoints) : "—"} />
          <Metric label="In your tracker" value={String(active.length)} />
          <Metric label={`Research · ${creditLabel}`} value={researchLabel} />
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
              <p className="mt-3 text-sm text-muted">{running ? `${research!.progress.queriesRun} searches run, ${research!.progress.sourcesFound} sources found so far.` : "Not researched yet. Website segments are hypotheses until checked against public evidence."}</p>
            )}
            <p className="mt-2 text-sm">{active.length ? `${active.length} tracked · ${customers} marked customer` : "Nothing saved yet."}</p>
            <div className="mt-3 flex gap-4 text-sm font-bold">
              <Link href={`${base}/opportunities`} className="underline decoration-sun decoration-2 underline-offset-4">Opportunities →</Link>
              <Link href={`${base}/tracker`} className="underline decoration-sun decoration-2 underline-offset-4">Tracker →</Link>
            </div>
          </section>
          <section className="border-t-2 border-sun pt-4">
            <div className="flex items-center gap-2"><Compass aria-hidden="true" className="size-4" /><h3 className="font-display text-lg font-bold">Market</h3></div>
            <p className="mt-3 text-sm text-muted">{competitors.length ? `Verified alternatives: ${competitors.slice(0, 4).map((item) => item.name).join(", ")}${competitors.length > 4 ? ` and ${competitors.length - 4} more` : ""}.` : research ? "No competitor confirmed on its own site yet." : "Competitors are checked on their own sites during research."}</p>
            {pain && move.kind === "research" && move.title !== pain.problem && <p className="mt-2 text-sm"><strong>Top pain point:</strong> {pain.problem}</p>}
            <Link href={`${base}/intelligence`} className="mt-3 inline-block text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">Market intelligence →</Link>
          </section>
          <section className="border-t-2 border-sun pt-4">
            <div className="flex items-center gap-2"><Globe2 aria-hidden="true" className="size-4" /><h3 className="font-display text-lg font-bold">Website health</h3></div>
            <p className="mt-3 text-sm text-muted">{snapshot.website ? `${clear} clear · ${needsAttention} need attention across ${health.length} checks.` : "A website assessment isn’t available for this analysis."}</p>
            {fix && move.kind !== "website" && <p className="mt-2 text-sm"><strong>Priority:</strong> {fix.title}</p>}
            <Link href={`${base}/website`} className="mt-3 inline-block text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">Website review →</Link>
          </section>
        </div>

        {!access.founderPass && result && (restricted.opportunities > 0 || restricted.gaps > 0 || restricted.competitorDetails) && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sand-deep bg-sun-soft/60 p-5">
            <p className="max-w-xl text-sm">
              <strong>Your research found more than Explorer shows:</strong>{" "}
              {[restricted.opportunities > 0 && `${restricted.opportunities} more opportunities`, restricted.competitorDetails && "competitor pricing and capabilities", restricted.gaps > 0 && `${restricted.gaps} market gaps`].filter(Boolean).join(", ")}.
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
