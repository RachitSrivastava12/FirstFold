import type { ReactNode } from "react";
import Link from "next/link";
import { Database, Plus } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { ResearchPulse } from "@/components/workspace/research-pulse";
import { SiteIcon } from "@/components/workspace/site-icon";
import { MobileTabBar, SidebarNav } from "@/components/workspace/workspace-nav";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { formatDate, plural } from "@/lib/workspace/format";
import { displayName } from "@/lib/workspace/sections";

/**
 * The founder's workspace: a persistent sidebar on large screens, a compact
 * top bar plus bottom tabs below that. Purely presentational: the data comes
 * from one owner-checked read in the layout.
 */
export function WorkspaceShell({ snapshot, children }: { snapshot: AnalysisSnapshot; children: ReactNode }) {
  const name = displayName(snapshot);
  const analysed = formatDate(snapshot.completedAt ?? snapshot.createdAt);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <a
        href="#workspace-main"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-cream focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside
        aria-label="Workspace"
        className="sticky top-0 hidden h-dvh flex-col border-r border-sand-deep/70 bg-sand/35 lg:flex"
      >
        <div className="flex h-16 shrink-0 items-center px-5">
          <Link href="/" className="group -m-1 flex rounded-lg p-1" aria-label="FirstFold home">
            <Logo />
          </Link>
        </div>

        <div className="mx-3 mb-4 flex items-center gap-3 rounded-2xl px-2.5 py-2">
          <SiteIcon domain={snapshot.domain} name={name} className="size-10 text-lg" />
          <div className="min-w-0">
            <p className="truncate font-display text-[1.05rem] leading-tight font-bold tracking-tight">{name}</p>
            <p className="truncate font-mono text-xs text-muted">{snapshot.domain}</p>
            <Link href="/workspaces" className="text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">Switch workspace</Link>
          </div>
        </div>

        <SidebarNav analysisId={snapshot.id} />

        <div className="mt-auto flex flex-col gap-3 border-t border-sand-deep/70 p-4">
          <Link
            href={`/new?from=${encodeURIComponent(`/analyse/${snapshot.id}`)}`}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-4 text-sm font-semibold text-ink transition-[border-color,transform] duration-200 hover:border-ink/40 active:scale-[0.98]"
          >
            <Plus aria-hidden="true" className="size-4" />
            Analyse another website
          </Link>
          <p className="text-center text-xs leading-relaxed text-muted">
            {analysed ? `Analysed ${analysed}` : null}
            {analysed && snapshot.sources.length > 0 ? " · " : null}
            {snapshot.sources.length > 0 ? `${plural(snapshot.sources.length, "page")} read` : null}
          </p>
          {snapshot.persistence === "memory" ? (
            <p className="flex items-start gap-1.5 rounded-xl border border-dashed border-sand-deep px-3 py-2 text-xs text-muted">
              <Database aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Development mode: stored in memory until the server restarts.
            </p>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 border-b border-sand-deep/70 bg-cream/95 backdrop-blur-[2px] lg:hidden">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <Link href="/" aria-label="FirstFold home" className="group -m-1 flex shrink-0 rounded-lg p-1">
              <LogoMark className="size-7 -rotate-6" />
            </Link>
            <span aria-hidden="true" className="h-6 w-px bg-sand-deep" />
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <SiteIcon domain={snapshot.domain} name={name} className="size-7 text-sm" />
              <p className="min-w-0 truncate text-sm">
                <span className="font-semibold">{name}</span>
                {name !== snapshot.domain ? <span className="text-muted"> · {snapshot.domain}</span> : null}
              </p>
            </div>
            <Link href="/workspaces" className="inline-flex min-h-10 shrink-0 items-center text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">Workspaces</Link>
            <Link
              href={`/new?from=${encodeURIComponent(`/analyse/${snapshot.id}`)}`}
              aria-label="Analyse another website"
              className="flex size-10 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-white text-ink transition-colors hover:border-ink/40"
            >
              <Plus aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </header>

        <main id="workspace-main" tabIndex={-1} className="flex-1 pb-28 outline-none lg:pb-16">
          {children}
        </main>

        <MobileTabBar analysisId={snapshot.id} />
        <ResearchPulse analysisId={snapshot.id} />
      </div>
    </div>
  );
}
