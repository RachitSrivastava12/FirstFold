import { ChevronDown, ExternalLink, Quote } from "lucide-react";
import type { SourceView } from "@/lib/analysis/types";
import type { Basis } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

/**
 * How every claim shows where it came from: its basis (seen on the site /
 * our reading / not stated / to validate), the verified quote, and links to
 * the source pages. Evidence stays one click away instead of crowding the
 * finding it supports.
 */

export type SourceMap = Map<string, SourceView>;

export function toSourceMap(sources: SourceView[]): SourceMap {
  return new Map(sources.map((source) => [source.key, source]));
}

const BASIS: Record<Basis | "recommendation", { label: string; dot: string; description: string }> = {
  observed: { label: "On your site", dot: "bg-leaf", description: "Stated on your website, quote verified" },
  inferred: { label: "Our reading", dot: "bg-scribble", description: "A reasonable inference, not stated outright" },
  unknown: { label: "Not stated", dot: "bg-faint", description: "Your website doesn't say" },
  recommendation: { label: "To validate", dot: "bg-coral", description: "A recommendation to test before acting on it" },
};

export function BasisBadge({ basis, className }: { basis: Basis | "recommendation"; className?: string }) {
  const info = BASIS[basis];
  return (
    <span
      title={info.description}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sand-deep bg-cream px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-muted",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", info.dot)} />
      {info.label}
      <span className="sr-only">: {info.description}</span>
    </span>
  );
}

const PAGE_LABEL: Record<string, string> = {
  homepage: "Homepage",
  pricing: "Pricing",
  features: "Features",
  use_cases: "Use cases",
  customers: "Customers",
  integrations: "Integrations",
  docs: "Docs",
  about: "About",
  faq: "FAQ",
};

export function pageTypeLabel(type: string): string {
  return PAGE_LABEL[type] ?? type.replace(/_/g, " ");
}

export function sourceLabel(source: SourceView): string {
  return pageTypeLabel(source.pageType);
}

export function SourceChips({ keys, sources, className }: { keys: string[]; sources: SourceMap; className?: string }) {
  const known = keys.map((key) => sources.get(key)).filter((source): source is SourceView => Boolean(source));
  if (known.length === 0) return null;
  return (
    <span className={cn("inline-flex flex-wrap gap-1.5", className)}>
      {known.map((source) => (
        <a
          key={source.key}
          href={source.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex min-h-7 items-center gap-1 rounded-full bg-sand/80 px-2.5 text-xs font-medium text-muted transition-colors hover:bg-sand-deep hover:text-ink"
        >
          <span className="sr-only">Source: </span>
          {sourceLabel(source)}
          <ExternalLink aria-hidden="true" className="size-3" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ))}
    </span>
  );
}

export function EvidenceQuote({ text, className }: { text: string; className?: string }) {
  return (
    <blockquote className={cn("flex gap-2 border-l-2 border-sun pl-3 text-sm leading-relaxed text-muted", className)}>
      <Quote aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-faint" />
      <span className="text-pretty">{text}</span>
    </blockquote>
  );
}

/** A quiet inline basis marker: a coloured dot and a short label. */
export function BasisLabel({ basis, className }: { basis: Basis | "recommendation"; className?: string }) {
  const info = BASIS[basis];
  return (
    <span title={info.description} className={cn("inline-flex items-center gap-1.5 text-xs text-muted", className)}>
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", info.dot)} />
      {info.label}
      <span className="sr-only">: {info.description}</span>
    </span>
  );
}

/**
 * The quote behind a claim, collapsed by default. Without a verified quote it
 * falls back to plain source links, and to nothing when there's no source.
 */
export function EvidenceToggle({
  evidence,
  keys,
  sources,
  className,
  label = "Evidence",
}: {
  evidence: string | null;
  keys: string[];
  sources: SourceMap;
  className?: string;
  label?: string;
}) {
  if (!evidence) return <SourceChips keys={keys} sources={sources} className={className} />;
  const pages = keys.map((key) => sources.get(key)).filter((source): source is SourceView => Boolean(source));
  return (
    <details className={cn("group/evidence min-w-0", className)}>
      <summary className="inline-flex min-h-7 cursor-pointer list-none items-center gap-1.5 rounded-md text-xs font-medium text-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
        <Quote aria-hidden="true" className="size-3" />
        {label}
        {pages.length > 0 ? <span className="text-faint">· {pages.map(sourceLabel).join(", ")}</span> : null}
        <ChevronDown aria-hidden="true" className="size-3 transition-transform group-open/evidence:rotate-180" />
      </summary>
      <div className="mt-1.5 flex flex-col gap-2 pb-1">
        <EvidenceQuote text={evidence} />
        <SourceChips keys={keys} sources={sources} className="pl-3" />
      </div>
    </details>
  );
}

/** Basis marker and evidence on one line, under a claim. */
export function ClaimMeta({
  basis,
  evidence,
  keys,
  sources,
  className,
}: {
  basis: Basis | "recommendation";
  evidence: string | null;
  keys: string[];
  sources: SourceMap;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start gap-x-4 gap-y-1", className)}>
      <BasisLabel basis={basis} className="min-h-7" />
      <EvidenceToggle evidence={evidence} keys={keys} sources={sources} />
    </div>
  );
}
