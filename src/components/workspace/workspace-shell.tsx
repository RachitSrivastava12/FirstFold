import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronsUpDown, Database, Plus } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { ResearchPulse } from "@/components/workspace/research-pulse";
import { AskFirstFold } from "@/components/workspace/assistant/ask-firstfold";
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
/** Another workspace of the same signed-in owner, for the selector. */
export type OtherWorkspace = { domain: string; href: string; locked: boolean };

export function WorkspaceShell({ snapshot, others = null, children }: { snapshot: AnalysisSnapshot; others?: OtherWorkspace[] | null; children: ReactNode }) {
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

        {others === null ? (
          <div className="mx-3 mb-4 flex items-center gap-3 rounded-2xl px-2.5 py-2">
            <SiteIcon domain={snapshot.domain} name={name} className="size-10 text-lg" />
            <div className="min-w-0">
              <p className="truncate font-display text-[1.05rem] leading-tight font-bold tracking-tight">{name}</p>
              <p className="truncate font-mono text-xs text-muted">{snapshot.domain}</p>
            </div>
          </div>
        ) : (
          <details className="group relative mx-3 mb-4">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl border border-transparent px-2.5 py-2 transition-colors hover:border-sand-deep hover:bg-white group-open:border-sand-deep group-open:bg-white [&::-webkit-details-marker]:hidden">
              <SiteIcon domain={snapshot.domain} name={name} className="size-10 text-lg" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[1.05rem] leading-tight font-bold tracking-tight">{name}</span>
                <span className="block truncate font-mono text-xs text-muted">{snapshot.domain}</span>
              </span>
              <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted" />
              <span className="sr-only">Switch workspace</span>
            </summary>
            <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-2xl border border-sand-deep bg-white p-2 shadow-lift">
              <p className="px-2 pt-1 pb-1.5 font-mono text-[0.6875rem] tracking-wider text-scribble uppercase">Your workspaces</p>
              {others.length === 0 ? (
                <p className="px-2 pb-2 text-xs text-muted">This is your only workspace.</p>
              ) : (
                <ul>
                  {others.map((item) => (
                    <li key={item.href}>
                      <Link href={item.href} className="flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm hover:bg-sand/60">
                        <SiteIcon domain={item.domain} name={item.domain} className="size-6 text-xs" />
                        <span className="min-w-0 flex-1 truncate">{item.domain}</span>
                        {item.locked && <span className="text-xs text-muted">Locked</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-1 border-t border-sand-deep pt-1">
                <Link href="/workspaces" className="flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold hover:bg-sand/60">All workspaces</Link>
              </div>
            </div>
          </details>
        )}

        <SidebarNav analysisId={snapshot.id} />

        <div className="mt-auto flex flex-col gap-3 border-t border-sand-deep/70 p-4">
          <Link
            href={`/new?from=${encodeURIComponent(`/analyse/${snapshot.id}`)}`}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-4 text-sm font-semibold text-ink transition-[border-color,transform] duration-200 hover:border-ink/40 active:scale-[0.98]"
          >
            <Plus aria-hidden="true" className="size-4" />
            Analyse another website
          </Link>
          {others !== null ? (
            <nav aria-label="Account" className="flex items-center justify-center gap-4 text-xs font-semibold text-muted">
              <Link href="/workspaces" className="inline-flex min-h-9 items-center underline-offset-4 hover:text-ink hover:underline">All workspaces</Link>
              <span aria-hidden="true" className="size-1 rounded-full bg-sand-deep" />
              <Link href="/account" className="inline-flex min-h-9 items-center underline-offset-4 hover:text-ink hover:underline">Account &amp; plan</Link>
            </nav>
          ) : null}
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
            <Link href="/workspaces" className="inline-flex min-h-10 shrink-0 items-center text-xs font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">Switch</Link>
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
        <AskFirstFold analysisId={snapshot.id} productName={name} />
      </div>
    </div>
  );
}
