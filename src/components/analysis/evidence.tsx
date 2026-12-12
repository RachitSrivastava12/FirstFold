import { ExternalLink, Quote } from "lucide-react";
import type { SourceView } from "@/lib/analysis/types";
import type { Basis } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

/**
 * How every claim shows where it came from: a basis badge (seen on the site /
 * our reading / not stated), the verified quote, and links to the source pages.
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
  about: "About",
};

export function sourceLabel(source: SourceView): string {
  return PAGE_LABEL[source.pageType] ?? source.pageType;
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
