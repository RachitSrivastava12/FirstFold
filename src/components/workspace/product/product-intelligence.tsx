import type { ReactNode } from "react";
import { FlaskConical, Lightbulb } from "lucide-react";
import { BasisLabel, ClaimMeta, EvidenceToggle, SourceChips, toSourceMap, type SourceMap } from "@/components/analysis/evidence";
import { Label, SectionTitle } from "@/components/workspace/section-title";
import { CaveatList, SourcesPanel } from "@/components/workspace/sources-panel";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import type { Fact, Item, ProductProfile } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

/**
 * Product Intelligence: the verified product profile, organised around
 * positioning. Each claim carries its basis and, on demand, its evidence.
 */
export function ProductIntelligence({ snapshot, profile }: { snapshot: AnalysisSnapshot; profile: ProductProfile }) {
  const sources = toSourceMap(snapshot.sources);
  const recommendation = profile.positioningRecommendation;

  return (
    <div className="workspace-container py-8 sm:py-10">
      <section aria-labelledby="identity-title" className="max-w-3xl">
        <h2 id="identity-title" className="sr-only">
          The product
        </h2>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-display text-[clamp(1.6rem,3.2vw,2.1rem)] leading-tight font-bold tracking-[-0.03em]">
            {profile.productName.value ?? snapshot.domain}
          </span>
          {profile.category.value ? <span className="text-muted">{profile.category.value}</span> : null}
        </p>
        {profile.description.value ? (
          <p className="mt-3 text-lg leading-relaxed text-pretty">{profile.description.value}</p>
        ) : null}
        <ClaimMeta
          basis={profile.description.basis}
          evidence={profile.description.evidence}
          keys={profile.description.sources}
          sources={sources}
          className="mt-2"
        />
      </section>

      <section aria-labelledby="positioning-title" className="mt-12">
        <SectionTitle id="positioning-title">Positioning today</SectionTitle>
        <dl className="mt-5 grid overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile md:grid-cols-2">
          <FactCell label="The problem it solves" fact={profile.primaryProblem} sources={sources} />
          <FactCell label="Who it's for" fact={profile.targetAudience} sources={sources} />
          <FactCell label="Value proposition" fact={profile.valueProposition} sources={sources} />
          <FactCell label="How it positions itself" fact={profile.currentPositioning} sources={sources} />
        </dl>
      </section>

      <section
        aria-labelledby="opportunity-title"
        className="mt-6 grid gap-5 rounded-[1.25rem] border border-ink/10 bg-sun-soft p-6 sm:p-7 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-10"
      >
        <div>
          <p className="flex items-center gap-2 font-mono text-[0.6875rem] tracking-[0.08em] uppercase">
            <Lightbulb aria-hidden="true" className="size-4" />
            <span id="opportunity-title">Positioning opportunity</span>
          </p>
          <p className="mt-3 font-display text-[clamp(1.25rem,2.4vw,1.6rem)] leading-snug font-bold tracking-tight text-balance">
            {recommendation.recommendation}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <BasisLabel basis="recommendation" className="text-ink/70" />
            <SourceChips keys={recommendation.sources} sources={sources} />
          </div>
        </div>
        <div className="flex flex-col gap-4 text-sm leading-relaxed">
          {recommendation.rationale ? (
            <div>
              <Label className="text-ink/70">Why</Label>
              <p className="mt-1">{recommendation.rationale}</p>
            </div>
          ) : null}
          {recommendation.howToValidate ? (
            <p className="flex gap-2.5 rounded-xl bg-white/70 px-3.5 py-2.5">
              <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-scribble" />
              <span>
                <span className="font-semibold">Check it first: </span>
                {recommendation.howToValidate}
              </span>
            </p>
          ) : null}
        </div>
      </section>

      <div className="mt-14 grid gap-10 lg:grid-cols-2 lg:gap-8">
        <ItemSection
          id="capabilities"
          title="What it does"
          items={profile.capabilities}
          sources={sources}
          empty="The pages we read don't describe specific capabilities."
        />
        <ItemSection
          id="differentiators"
          title="What sets it apart"
          items={profile.differentiators}
          sources={sources}
          empty="The pages we read don't claim a clear differentiator. That's worth fixing: visitors compare."
        />
      </div>

      <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <section aria-labelledby="model-title">
          <SectionTitle id="model-title">Business model and pricing</SectionTitle>
          <dl className="mt-5 divide-y divide-sand-deep/60 rounded-[1.25rem] border border-sand-deep/80 bg-white px-5 shadow-tile">
            <FactRow label="Business model" fact={profile.businessModel} sources={sources} />
            <FactRow label="Pricing" fact={profile.pricing} sources={sources} />
            <div className="py-4">
              <dt>
                <Label>Calls to action</Label>
              </dt>
              <dd className="mt-2">
                {profile.callsToAction.length === 0 ? (
                  <p className="text-sm text-muted italic">We didn&apos;t find a clear call to action.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {profile.callsToAction.map((cta) => (
                      <li key={cta.label} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                        <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs font-semibold text-cream">{cta.label}</span>
                        <span className="text-muted">{cta.purpose}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
        </section>

        <ItemSection
          id="problems"
          title="Other problems it solves"
          items={profile.secondaryProblems}
          sources={sources}
          empty="Only the primary problem is described on the pages we read."
        />
      </div>

      <SourcesPanel sources={snapshot.sources} extractedAt={snapshot.homepage?.extractedAt ?? null}>
        <div className="grid gap-3 md:grid-cols-2">
          <CaveatList title="Not clear on the pages we read" items={profile.missingInformation} />
          <CaveatList title="What we're unsure about" items={profile.uncertainties} />
        </div>
      </SourcesPanel>
    </div>
  );
}

function FactCell({ label, fact, sources }: { label: string; fact: Fact; sources: SourceMap }) {
  return (
    <div className="-mt-px -ml-px flex flex-col gap-2 border-t border-l border-sand-deep/60 p-5 sm:p-6">
      <dt>
        <Label>{label}</Label>
      </dt>
      <dd className="flex flex-1 flex-col gap-2">
        <FactValue fact={fact} />
        <ClaimMeta basis={fact.basis} evidence={fact.evidence} keys={fact.sources} sources={sources} className="mt-auto" />
      </dd>
    </div>
  );
}

function FactRow({ label, fact, sources }: { label: string; fact: Fact; sources: SourceMap }) {
  return (
    <div className="flex flex-col gap-1.5 py-4">
      <dt>
        <Label>{label}</Label>
      </dt>
      <dd className="flex flex-col gap-1.5">
        <FactValue fact={fact} />
        <ClaimMeta basis={fact.basis} evidence={fact.evidence} keys={fact.sources} sources={sources} />
      </dd>
    </div>
  );
}

function FactValue({ fact }: { fact: Fact }) {
  return fact.value ? (
    <p className="leading-relaxed text-pretty">{fact.value}</p>
  ) : (
    <p className="text-muted italic">Not stated on the pages we read.</p>
  );
}

function ItemSection({
  id,
  title,
  items,
  sources,
  empty,
}: {
  id: string;
  title: string;
  items: Item[];
  sources: SourceMap;
  empty: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0">
      <SectionTitle id={`${id}-title`} aside={items.length > 0 ? <span className="text-muted">{items.length}</span> : null}>
        {title}
      </SectionTitle>
      {items.length === 0 ? (
        <p className="mt-5 text-sm leading-relaxed text-muted">{empty}</p>
      ) : (
        <ul className="mt-5 divide-y divide-sand-deep/60 rounded-[1.25rem] border border-sand-deep/80 bg-white px-5 shadow-tile">
          {items.map((item) => (
            <li key={item.value} className="flex flex-col gap-1 py-3.5">
              <p className="leading-snug">{item.value}</p>
              <div className={cn("flex flex-wrap items-start gap-x-4")}>
                <BasisLabel basis={item.basis} className="min-h-7" />
                <EvidenceToggle evidence={item.evidence} keys={item.sources} sources={sources} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
