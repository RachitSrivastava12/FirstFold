"use client";

import { useState, type ReactNode } from "react";
import { ExternalLink, FileText, FileX } from "lucide-react";
import { BasisLabel, pageTypeLabel, sourceLabel } from "@/components/analysis/evidence";
import { Drawer } from "@/components/workspace/drawer";
import { Label } from "@/components/workspace/section-title";
import type { SourceView } from "@/lib/analysis/types";
import type { Coverage } from "@/lib/intelligence/coverage";
import { formatDate, plural } from "@/lib/workspace/format";

const SKIP_REASON: Record<Coverage["skipped"][number]["reason"], string> = {
  budget: "not read: page limit",
  time: "not read: ran out of time",
  failed: "couldn't load",
  blocked: "blocked our visit",
  empty: "no usable text",
  off_site: "redirected elsewhere",
};

export type Caveats = { title: string; items: string[] };

/**
 * Sources and method for a page, one click away in a side panel instead of
 * repeated at the bottom of every page: which pages were read (and which
 * weren't), how to read the claim markers, and the page's own caveats.
 */
export function SourcesDrawer({
  sources,
  coverage,
  extractedAt,
  caveats = [],
  children,
}: {
  sources: SourceView[];
  coverage: Coverage | null;
  extractedAt: string | null;
  caveats?: Caveats[];
  /** Extra page-specific method notes. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;
  const date = formatDate(extractedAt);
  const skipped = (coverage?.skipped ?? []).filter((item) => item.reason !== "budget");
  const notRead = (coverage?.skipped ?? []).filter((item) => item.reason === "budget");
  const caveatCount = caveats.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-1 text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <FileText aria-hidden="true" className="size-3.5" />
        Based on {plural(sources.length, "page")}
        {caveatCount > 0 ? <span className="text-faint">· {plural(caveatCount, "caveat")}</span> : null}
      </button>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Sources and method"
        description={`We read ${plural(sources.length, "page")} of your website${date ? ` on ${date}` : ""}. Something we call unclear may be explained on a page we didn't read.`}
      >
        <div className="flex flex-col gap-7 text-sm">
          <div>
            <Label>Pages we read</Label>
            <ul className="mt-2 divide-y divide-sand-deep/60 border-y border-sand-deep/60">
              {sources.map((source) => (
                <li key={source.key} className="flex items-center gap-3 py-2.5">
                  <FileText aria-hidden="true" className="size-4 shrink-0 text-faint" />
                  <span className="w-[5.5rem] shrink-0 font-semibold">{sourceLabel(source)}</span>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-xs text-muted hover:text-ink"
                  >
                    <span className="truncate">{source.url.replace(/^https?:\/\//, "")}</span>
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                  {source.truncated ? <span className="shrink-0 text-xs text-coral">first part only</span> : null}
                </li>
              ))}
            </ul>
          </div>

          {skipped.length > 0 || notRead.length > 0 || (coverage?.notFound.length ?? 0) > 0 ? (
            <div>
              <Label>Coverage limits</Label>
              <ul className="mt-2 flex flex-col gap-1.5 text-muted">
                {skipped.map((item) => (
                  <li key={item.url} className="flex items-center gap-2">
                    <FileX aria-hidden="true" className="size-3.5 shrink-0 text-faint" />
                    <span className="truncate font-mono text-xs">{item.url.replace(/^https?:\/\//, "")}</span>
                    <span className="shrink-0 text-xs">{SKIP_REASON[item.reason]}</span>
                  </li>
                ))}
                {notRead.length > 0 ? (
                  <li className="flex items-start gap-2">
                    <FileX aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-faint" />
                    <span>
                      {plural(notRead.length, "more relevant page")} found but not read, to keep each analysis within its budget (
                      {[...new Set(notRead.map((item) => pageTypeLabel(item.type).toLowerCase()))].join(", ")}).
                    </span>
                  </li>
                ) : null}
                {coverage && coverage.notFound.length > 0 ? (
                  <li className="flex items-start gap-2">
                    <FileX aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-faint" />
                    <span>
                      We didn&apos;t find {coverage.notFound.map((type) => pageTypeLabel(type).toLowerCase()).join(", ")} pages.
                    </span>
                  </li>
                ) : null}
              </ul>
            </div>
          ) : null}

          <div>
            <Label>How to read the markers</Label>
            <dl className="mt-2 grid gap-2">
              <Marker basis="observed">Stated on your site. The quote was matched against the page text.</Marker>
              <Marker basis="inferred">Our interpretation. Reasonable, but not stated outright.</Marker>
              <Marker basis="unknown">The pages we read don&apos;t say.</Marker>
              <Marker basis="recommendation">A suggestion or hypothesis. Test it before you rely on it.</Marker>
            </dl>
          </div>

          {children}

          {caveats
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <div key={group.title}>
                <Label>{group.title}</Label>
                <ul className="mt-2 flex flex-col gap-1.5 pl-4 text-muted">
                  {group.items.map((item) => (
                    <li key={item} className="list-disc leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </Drawer>
    </>
  );
}

function Marker({ basis, children }: { basis: "observed" | "inferred" | "unknown" | "recommendation"; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-3">
      <dt>
        <BasisLabel basis={basis} className="font-semibold text-ink" />
      </dt>
      <dd className="text-muted">{children}</dd>
    </div>
  );
}
