import type { ReactNode } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { BasisLabel, sourceLabel } from "@/components/analysis/evidence";
import { Label, SectionTitle } from "@/components/workspace/section-title";
import type { SourceView } from "@/lib/analysis/types";
import { formatDate, plural } from "@/lib/workspace/format";

/**
 * The method behind a page: which pages were read, how to read the claim
 * markers, and anything we're unsure about. Lives at the bottom of each page
 * so evidence is always available without crowding the findings.
 */
export function SourcesPanel({
  sources,
  extractedAt,
  children,
}: {
  sources: SourceView[];
  extractedAt: string | null;
  /** Page-specific uncertainties or open questions. */
  children?: ReactNode;
}) {
  const date = formatDate(extractedAt);
  return (
    <section aria-labelledby="evidence-title" id="evidence" className="mt-14 border-t border-sand-deep/70 pt-10">
      <SectionTitle
        id="evidence-title"
        description={`We read ${plural(sources.length, "page")} of your website${date ? ` on ${date}` : ""}. Anything we call unclear may still be explained on a page we didn't read.`}
      >
        Evidence and method
      </SectionTitle>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div>
          <Label>Pages we read</Label>
          <ul className="mt-3 divide-y divide-sand-deep/60 border-y border-sand-deep/60">
            {sources.map((source) => (
              <li key={source.key} className="flex items-center gap-3 py-2.5">
                <FileText aria-hidden="true" className="size-4 shrink-0 text-faint" />
                <span className="w-[4.75rem] shrink-0 text-sm font-semibold">{sourceLabel(source)}</span>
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
                {source.truncated ? <span className="shrink-0 text-xs text-faint">first part only</span> : null}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <Label>How to read the markers</Label>
          <dl className="mt-3 grid gap-2.5 text-sm">
            <Marker basis="observed">Stated on your site. The quote was matched against the page text.</Marker>
            <Marker basis="inferred">Our interpretation. Reasonable, but not stated outright.</Marker>
            <Marker basis="unknown">The pages we read don&apos;t say.</Marker>
            <Marker basis="recommendation">A suggestion. Test it before you rely on it.</Marker>
          </dl>
        </div>
      </div>

      {children ? <div className="mt-8">{children}</div> : null}
    </section>
  );
}

function Marker({ basis, children }: { basis: "observed" | "inferred" | "unknown" | "recommendation"; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-3">
      <dt>
        <BasisLabel basis={basis} className="font-semibold text-ink" />
      </dt>
      <dd className="text-muted">{children}</dd>
    </div>
  );
}

/** A collapsible list of caveats, for the bottom of the evidence panel. */
export function CaveatList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <details className="group rounded-2xl border border-dashed border-sand-deep px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium marker:text-faint">
        {title} <span className="text-muted">({items.length})</span>
      </summary>
      <ul className="mt-2 flex flex-col gap-1.5 pl-4 text-muted">
        {items.map((item) => (
          <li key={item} className="list-disc leading-relaxed">
            {item}
          </li>
        ))}
      </ul>
    </details>
  );
}
