import { TriangleAlert } from "lucide-react";
import { EvidenceToggle, toSourceMap } from "@/components/analysis/evidence";
import { ReanalyseButton } from "@/components/workspace/reanalyse-button";
import { SectionTitle } from "@/components/workspace/section-title";
import { CaveatList, SourcesPanel } from "@/components/workspace/sources-panel";
import { FirstImpression } from "@/components/workspace/website/first-impression";
import { FixList, Strengths } from "@/components/workspace/website/fixes";
import { HealthCheck } from "@/components/workspace/website/health-check";
import { MessagingTransformation } from "@/components/workspace/website/messaging";
import type { AnalysisSnapshot } from "@/lib/analysis/types";

/**
 * The Website Analysis page body. With a website review (schema version 2)
 * it shows all six sections; for older analyses it shows what was captured
 * and offers a fresh analysis rather than pretending the review exists.
 */
export function WebsiteAnalysis({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const sources = toSourceMap(snapshot.sources);
  const assessment = snapshot.website;

  return (
    <div className="workspace-container py-8 sm:py-10">
      <FirstImpression
        domain={snapshot.domain}
        homepage={snapshot.homepage}
        screenshotUrl={snapshot.homepage?.screenshotUrl ?? null}
        assessment={assessment}
        legacyCopy={{
          headline: snapshot.homepage?.firstHeading ?? null,
          subheadline: snapshot.homepage?.description ?? null,
          cta: null,
        }}
      />

      {assessment ? (
        <>
          <HealthCheck health={assessment.health} sources={sources} />
          <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_21rem]">
            <FixList fixes={assessment.fixes} sources={sources} />
            <Strengths strengths={assessment.strengths} sources={sources} />
          </div>
          <MessagingTransformation messaging={assessment.messaging} />
        </>
      ) : (
        <LegacyNotice snapshot={snapshot} sources={sources} />
      )}

      <SourcesPanel sources={snapshot.sources} extractedAt={snapshot.homepage?.extractedAt ?? null}>
        <CaveatList title="What we're unsure about" items={snapshot.profile?.uncertainties ?? []} />
      </SourcesPanel>
    </div>
  );
}

function LegacyNotice({ snapshot, sources }: { snapshot: AnalysisSnapshot; sources: ReturnType<typeof toSourceMap> }) {
  const notes = snapshot.profile?.messagingWeaknesses ?? [];
  return (
    <>
      <section
        aria-labelledby="legacy-title"
        className="mt-12 flex flex-col gap-5 rounded-[1.25rem] border border-dashed border-sand-deep bg-white/60 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7"
      >
        <div className="max-w-xl">
          <h2 id="legacy-title" className="font-display text-xl font-bold tracking-tight">
            This analysis doesn&apos;t include a website review
          </h2>
          <p className="mt-2 leading-relaxed text-muted text-pretty">
            It was made before FirstFold reviewed homepages. A fresh analysis adds a health check, prioritised fixes and
            messaging suggestions. Your product profile and customer hypotheses are still here in the meantime.
          </p>
        </div>
        <ReanalyseButton url={snapshot.normalizedUrl} domain={snapshot.domain} />
      </section>

      {notes.length > 0 ? (
        <section aria-labelledby="notes-title" className="mt-12">
          <SectionTitle id="notes-title" description="From the earlier analysis. Treat them as prompts to check, not conclusions.">
            Earlier notes on your messaging
          </SectionTitle>
          <ul className="mt-5 divide-y divide-sand-deep/60 rounded-[1.25rem] border border-sand-deep/80 bg-white px-5 shadow-tile">
            {notes.map((note) => (
              <li key={note.issue} className="flex gap-3 py-4">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-faint" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-semibold leading-snug">{note.issue}</p>
                  <p className="text-sm leading-relaxed text-muted">{note.explanation}</p>
                  <EvidenceToggle evidence={note.evidence} keys={note.sources} sources={sources} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
