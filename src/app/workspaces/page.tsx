import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowUpRight, Lock, Plus } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { WorkspaceListSkeleton } from "@/components/workspace/workspace-list-skeleton";
import { SiteIcon } from "@/components/workspace/site-icon";
import { SignOutButton } from "@/components/auth/account-actions";
import { requireAccountOwner, isSignedIn } from "@/lib/server/http";
import { entitlement, listWorkspaces, workspaceLimit } from "@/lib/server/product-store";
import { credits, formatDate } from "@/lib/workspace/format";

export const metadata: Metadata = { title: "Your workspaces", robots: { index: false } };

export default function WorkspacesPage({ searchParams }: PageProps<"/workspaces">) {
  return (
    <div className="min-h-dvh bg-cream">
      <header className="border-b border-sand-deep/70 bg-white">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="-m-1 rounded-lg p-1" aria-label="FirstFold home"><Logo /></Link>
          <nav aria-label="Account" className="flex items-center gap-4 text-sm font-semibold">
            <Link href="/account" className="inline-flex min-h-10 items-center underline decoration-sun decoration-2 underline-offset-4">Account</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="page-container max-w-4xl py-10 sm:py-14">
        <Suspense fallback={<WorkspaceListSkeleton />}>
          <Workspaces searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function Workspaces({ searchParams }: Pick<PageProps<"/workspaces">, "searchParams">) {
  if (!(await isSignedIn())) redirect("/signin?next=/workspaces");
  const owner = await requireAccountOwner();
  const [access, workspaces, query] = await Promise.all([entitlement(owner), listWorkspaces(owner), searchParams]);
  const limit = workspaceLimit(access.founderPass);
  const live = workspaces.filter((item) => item.live);
  const locked = workspaces.filter((item) => item.live && !item.active).length;
  const claimed = query.claimed === "1";

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-deep pb-5">
        <div>
          <p className="font-hand text-xl text-scribble">Your FirstFold</p>
          <h1 className="font-display text-3xl font-bold tracking-tight">Workspaces</h1>
          <p className="mt-1 text-sm text-muted">
            {access.founderPass ? "Founder Pass" : "Explorer"} · {Math.min(live.length, limit)} of {limit} {limit === 1 ? "workspace" : "workspaces"} in use
            {access.founderPass ? ` · ${credits(access.refreshesRemaining)} available` : ""}
          </p>
        </div>
        <Link href="/new" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-cream hover:bg-ink/85">
          <Plus aria-hidden="true" className="size-4" />
          Analyse another website
        </Link>
      </div>

      {claimed && <p role="status" className="rounded-xl bg-sun-soft p-4 text-sm">Your work from this browser is now in your account.</p>}
      {locked > 0 && (
        <p className="rounded-xl border border-sand-deep bg-white p-4 text-sm">
          <strong>{locked} {locked === 1 ? "workspace is" : "workspaces are"} locked</strong> because {access.founderPass ? "you’re at the Founder Pass limit of 5" : "Explorer includes one workspace"}. Locked workspaces stay readable; research and saving prospects need a free slot{access.founderPass ? "." : ". Founder Pass includes five."}
        </p>
      )}

      {workspaces.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sand-deep p-8 text-center">
          <p className="font-display text-xl font-bold">No workspaces yet</p>
          <p className="mt-1 text-sm text-muted">Analyse your product’s website to create your first workspace.</p>
          <Link href="/new" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-sm font-bold text-cream">Analyse a website</Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {workspaces.map((item) => (
            <li key={item.id} className="group relative flex flex-col rounded-2xl border border-sand-deep bg-white p-5 shadow-tile transition-[border-color,transform] duration-200 focus-within:border-ink/40 hover:-translate-y-0.5 hover:border-ink/30 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
              <div className="flex items-start gap-3">
                <SiteIcon domain={item.domain} name={item.domain} className="size-10 text-lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-xl leading-tight font-bold break-all">
                    {item.latestAnalysisId ? (
                      <Link href={`/analyse/${item.latestAnalysisId}/overview`} className="outline-none after:absolute after:inset-0 after:rounded-2xl">
                        {item.domain}
                      </Link>
                    ) : item.domain}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">Created {formatDate(item.createdAt) ?? "recently"} · {item.analysesCount} {item.analysesCount === 1 ? "review" : "reviews"}</p>
                </div>
                {!item.active && item.live && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sand px-2.5 py-1 text-xs font-bold"><Lock aria-hidden="true" className="size-3" />Locked</span>}
                {!item.live && <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-xs font-bold">Review failed</span>}
              </div>
              <p className="mt-4 flex items-center gap-2 text-sm">
                <span aria-hidden="true" className={item.includedRunUsed ? "size-2 rounded-full bg-leaf" : "size-2 rounded-full bg-sun"} />
                {item.includedRunUsed ? (item.lastResearchAt ? `Researched ${formatDate(item.lastResearchAt)}` : "Research started") : "Included research ready to run"}
              </p>
              {item.latestAnalysisId && (
                <span aria-hidden="true" className="mt-4 inline-flex items-center gap-1 text-sm font-bold underline decoration-sun decoration-2 underline-offset-4 group-hover:decoration-ink">
                  Open workspace <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end"><SignOutButton /></div>
    </div>
  );
}
