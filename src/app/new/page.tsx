import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { NewWorkspaceForm } from "@/components/workspace/new/new-workspace-form";
import { requireAccountOwner, isSignedIn } from "@/lib/server/http";
import { entitlement, listWorkspaces, workspaceLimit } from "@/lib/server/product-store";

export const metadata: Metadata = { title: "Analyse another website", robots: { index: false } };

const pulse = "animate-pulse motion-reduce:animate-none";

/** Signed-in founders add a website here, inside the app, instead of the marketing page. */
export default function NewWorkspacePage({ searchParams }: PageProps<"/new">) {
  return (
    <div className="min-h-dvh bg-cream">
      <header className="border-b border-sand-deep/70 bg-white">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="-m-1 rounded-lg p-1" aria-label="FirstFold home"><Logo /></Link>
          <Link href="/workspaces" className="text-sm font-semibold underline decoration-sun decoration-2 underline-offset-4">Workspaces</Link>
        </div>
      </header>
      <main id="main" className="page-container max-w-2xl py-10 sm:py-14">
        <Suspense fallback={<div aria-busy="true" className="space-y-4"><p className="sr-only" role="status">Loading…</p><div className={`h-9 w-72 rounded-lg bg-sand ${pulse}`} /><div className={`h-14 rounded-full bg-white shadow-tile ${pulse}`} /></div>}>
          <NewWorkspace searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function NewWorkspace({ searchParams }: Pick<PageProps<"/new">, "searchParams">) {
  if (!(await isSignedIn())) redirect("/signin?next=/new");
  const owner = await requireAccountOwner();
  const [access, workspaces, query] = await Promise.all([entitlement(owner), listWorkspaces(owner), searchParams]);
  const limit = workspaceLimit(access.founderPass);
  const used = Math.min(workspaces.filter((item) => item.live).length, limit);
  const slotsLeft = Math.max(0, limit - used);
  // Only same-origin workspace paths are honoured as the way back.
  const from = typeof query.from === "string" && /^\/analyse\/[\w-]+(?:\/[\w-]+)?$/.test(query.from) ? query.from : "/workspaces";
  const anyWorkspace = workspaces.find((item) => item.latestAnalysisId)?.latestAnalysisId ?? null;

  return (
    <div className="space-y-7">
      <Link href={from} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft aria-hidden="true" className="size-4" /> Back
      </Link>
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Analyse another website</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {slotsLeft > 0
            ? `${slotsLeft} of ${limit} ${limit === 1 ? "workspace" : "workspaces"} free. A new website uses one, and ${access.founderPass ? "comes with its first research run included" : "Explorer includes one research run"}.`
            : `All ${limit} of your ${limit === 1 ? "workspace is" : "workspaces are"} in use. You can still reopen any of them.`}
        </p>
      </div>
      <NewWorkspaceForm
        slotsLeft={slotsLeft}
        existing={workspaces.map((item) => ({ domain: item.domain, analysisId: item.latestAnalysisId, locked: item.live && !item.active }))}
      />
      {slotsLeft <= 0 && !access.founderPass && anyWorkspace && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sun-soft/70 p-4 text-sm">
          <p>Founder Pass gives you five workspaces, each with an included research run, plus ten research credits. $19 once.</p>
          <UpgradeButton analysisId={anyWorkspace} label="Get Founder Pass · $19" />
        </div>
      )}
    </div>
  );
}
