"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppWindow, Compass, Fingerprint, Sprout, UsersRound, type LucideIcon } from "lucide-react";
import { sectionFromPathname, WORKSPACE_SECTIONS, workspaceHref, type SectionSlug } from "@/lib/workspace/sections";
import { cn } from "@/lib/utils";

/** One icon per question: the page, the product's identity, people, direction, growth. */
export const SECTION_ICONS: Record<SectionSlug, LucideIcon> = {
  overview: Fingerprint,
  opportunities: UsersRound,
  intelligence: Compass,
  tracker: Sprout,
  website: AppWindow,
  product: Fingerprint,
  customers: UsersRound,
  market: Compass,
  growth: Sprout,
};

function useActiveSection(): SectionSlug | null {
  return sectionFromPathname(usePathname());
}

export function SidebarNav({ analysisId }: { analysisId: string }) {
  const active = useActiveSection();
  return (
    <nav aria-label="Workspace" className="px-3">
      <ul className="flex flex-col gap-0.5">
        {WORKSPACE_SECTIONS.map((section) => {
          const Icon = SECTION_ICONS[section.slug];
          const current = section.slug === active;
          return (
            <li key={section.slug}>
              <Link
                href={workspaceHref(analysisId, section.slug)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "group flex min-h-11 items-center gap-3 rounded-xl px-2.5 text-[0.9375rem] transition-colors",
                  current
                    ? "bg-white font-semibold text-ink shadow-tile"
                    : "text-muted hover:bg-white/60 hover:text-ink",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                    current ? "bg-sun text-ink" : "text-faint group-hover:text-ink",
                  )}
                >
                  <Icon className="size-[1.05rem]" strokeWidth={current ? 2.25 : 1.85} />
                </span>
                <span className="min-w-0 flex-1 truncate">{section.label}</span>
                {section.status === "upcoming" ? (
                  <span className="-rotate-3 font-hand text-base leading-none font-bold text-scribble">
                    soon<span className="sr-only"> (not available yet)</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Below the large breakpoint the five sections move to a bottom tab bar. */
export function MobileTabBar({ analysisId }: { analysisId: string }) {
  const active = useActiveSection();
  return (
    <nav
      aria-label="Workspace"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-sand-deep/80 bg-cream/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-[2px] lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {WORKSPACE_SECTIONS.map((section) => {
          const Icon = SECTION_ICONS[section.slug];
          const current = section.slug === active;
          return (
            <li key={section.slug}>
              <Link
                href={workspaceHref(analysisId, section.slug)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] font-medium",
                  current ? "text-ink" : "text-muted",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("flex h-6 w-10 items-center justify-center rounded-full transition-colors", current && "bg-sun")}
                >
                  <Icon className="size-[1.05rem]" strokeWidth={current ? 2.25 : 1.85} />
                </span>
                <span className="max-w-full truncate">{section.shortLabel}</span>
                {section.status === "upcoming" ? <span className="sr-only">(not available yet)</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
