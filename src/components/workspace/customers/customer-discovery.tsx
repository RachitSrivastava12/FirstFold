import Link from "next/link";
import { ArrowRight, Lightbulb, SearchX } from "lucide-react";
import { buttonStyles } from "@/components/ui/button-styles";
import { SegmentExplorer } from "@/components/workspace/customers/segment-explorer";
import { ReanalyseButton } from "@/components/workspace/reanalyse-button";
import { SectionTitle } from "@/components/workspace/section-title";
import { CaveatList, SourcesPanel } from "@/components/workspace/sources-panel";
import { ERROR_CATALOG } from "@/lib/analysis/errors";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { displayName, progressHref } from "@/lib/workspace/sections";

/**
 * Customer Discovery. Today: hypotheses about who might need the product,
 * drawn from the website. Later: real prospects. The two are kept visibly
 * apart so a hypothesis is never mistaken for a lead.
 */
export function CustomerDiscovery({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const customers = snapshot.customers;
  const name = displayName(snapshot);

  return (
    <div className="workspace-container py-8 sm:py-10">
      <section aria-labelledby="hypotheses-title">
        <SectionTitle
          id="hypotheses-title"
          description={`Groups of people who might need ${name}, reasoned from what your website says. They're hypotheses to test, not leads: no real companies or people, and no buying signals.`}
        >
          Customer hypotheses
        </SectionTitle>
        <div className="mt-6">
          {customers ? <SegmentExplorer segments={customers.segments} sources={snapshot.sources} /> : <MissingCustomers snapshot={snapshot} />}
        </div>
        {customers ? (
          <div className="mt-4">
            <CaveatList title="Assumptions behind these hypotheses" items={customers.assumptions} />
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="prospects-title"
        className="mt-14 grid gap-6 rounded-[1.25rem] border border-dashed border-sand-deep p-6 sm:p-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
      >
        <div className="max-w-2xl">
          <p className="font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">Not available yet</p>
          <h2 id="prospects-title" className="mt-1.5 font-display text-xl font-bold tracking-tight">
            Real prospects
          </h2>
          <p className="mt-2 leading-relaxed text-muted text-pretty">
            The next step for Customer Discovery is finding real companies that match a hypothesis, with public evidence of
            why they might buy now, each one linked to its source. Until that&apos;s built, we won&apos;t show names, and
            we won&apos;t make any up.
          </p>
        </div>
        <span aria-hidden="true" className="flex size-14 -rotate-6 items-center justify-center rounded-2xl border border-ink/10 bg-white text-faint shadow-tile">
          <SearchX className="size-6" />
        </span>
      </section>

      <SourcesPanel sources={snapshot.sources} extractedAt={snapshot.homepage?.extractedAt ?? null} />
    </div>
  );
}

function MissingCustomers({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const stage = snapshot.stages.find((item) => item.id === "identify_customers");
  const error = stage?.status === "failed" ? stage.error : null;

  return (
    <div className="flex flex-col gap-4 rounded-[1.25rem] border border-sand-deep/80 bg-white p-6 shadow-tile sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3">
        <Lightbulb aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-faint" />
        <div>
          <p className="font-semibold">
            {error ? ERROR_CATALOG[error.code]?.title ?? "We couldn't identify your customers" : "Customer hypotheses aren't available for this analysis"}
          </p>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
            {error
              ? `${error.message} Your website analysis and product profile are unaffected.`
              : "They may have been made by an older version of FirstFold. A fresh analysis will produce them."}
          </p>
        </div>
      </div>
      {error?.retryable ? (
        <Link href={progressHref(snapshot.id)} className={`${buttonStyles.primary} min-h-10 shrink-0 text-sm`}>
          Retry on the analysis page
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      ) : (
        <ReanalyseButton url={snapshot.normalizedUrl} domain={snapshot.domain} />
      )}
    </div>
  );
}
