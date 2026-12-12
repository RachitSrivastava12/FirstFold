import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { SectionTile } from "@/components/workspace/section-art";
import { getSection, type SectionSlug } from "@/lib/workspace/sections";

/**
 * The compact header at the top of every workspace page: which question this
 * page answers, plus page-level context on the right.
 */
export function WorkspaceHeader({
  slug,
  websiteUrl,
  domain,
  meta,
}: {
  slug: SectionSlug;
  websiteUrl: string;
  domain: string;
  meta?: ReactNode;
}) {
  const section = getSection(slug);
  return (
    <header className="border-b border-sand-deep/70">
      <div className="workspace-container flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:py-7">
        <div className="flex min-w-0 items-center gap-4">
          <SectionTile slug={slug} className="hidden sm:flex" />
          <div className="min-w-0">
            <h1 className="font-display text-[1.75rem] leading-tight font-bold tracking-[-0.035em] text-balance sm:text-[2rem]">
              {section.label}
            </h1>
            <p className="mt-0.5 text-[0.9375rem] text-muted text-pretty">{section.question}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          {meta}
          <a
            href={websiteUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-sand-deep bg-white px-3.5 font-medium text-ink transition-colors hover:border-ink/40"
          >
            Visit {domain}
            <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      </div>
    </header>
  );
}
