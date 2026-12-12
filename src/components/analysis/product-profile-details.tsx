import type { ReactNode } from "react";
import { CircleHelp, MousePointerClick, TriangleAlert } from "lucide-react";
import { SectionTitle } from "@/components/analysis/discoveries";
import { BasisBadge, EvidenceQuote, SourceChips, sourceLabel, type SourceMap } from "@/components/analysis/evidence";
import type { SourceView } from "@/lib/analysis/types";
import type { Fact, Item, ProductProfile } from "@/lib/intelligence/schema";

/** The complete structured profile: the shared intelligence later stages build on. */
export function ProductProfileDetails({
  profile,
  sources,
  sourceList,
}: {
  profile: ProductProfile;
  sources: SourceMap;
  sourceList: SourceView[];
}) {
  return (
    <section aria-labelledby="profile-title" className="mt-16 sm:mt-20">
      <SectionTitle id="profile-title" eyebrow="the full picture">
        Your product profile
      </SectionTitle>
      <Legend />

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <Panel title="The basics">
          <dl className="divide-y divide-sand">
            <FactRow label="Category" fact={profile.category} sources={sources} />
            <FactRow label="Business model" fact={profile.businessModel} sources={sources} />
            <FactRow label="Pricing" fact={profile.pricing} sources={sources} />
            <FactRow label="Current positioning" fact={profile.currentPositioning} sources={sources} />
          </dl>
        </Panel>

        <Panel title="What it can do">
          <ItemList items={profile.capabilities} sources={sources} empty="No specific capabilities are described." />
        </Panel>

        <Panel title="Other problems it solves">
          <ItemList items={profile.secondaryProblems} sources={sources} empty="Only the primary problem is described." />
        </Panel>

        <Panel title="What sets it apart">
          <ItemList items={profile.differentiators} sources={sources} empty="Your website doesn't claim a clear differentiator." />
        </Panel>

        <Panel title="Calls to action" icon={<MousePointerClick aria-hidden="true" className="size-4" />}>
          {profile.callsToAction.length === 0 ? (
            <Empty>We didn&apos;t find a clear call to action.</Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {profile.callsToAction.map((cta) => (
                <li key={cta.label} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="rounded-full bg-ink px-3 py-1 text-sm font-semibold text-cream">{cta.label}</span>
                  <span className="text-sm text-muted">{cta.purpose}</span>
                  <SourceChips keys={cta.sources} sources={sources} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Where the messaging may lose people" icon={<TriangleAlert aria-hidden="true" className="size-4" />}>
          {profile.messagingWeaknesses.length === 0 ? (
            <Empty>No obvious weaknesses stood out.</Empty>
          ) : (
            <ul className="flex flex-col gap-4">
              {profile.messagingWeaknesses.map((weakness) => (
                <li key={weakness.issue} className="flex flex-col gap-1.5">
                  <p className="font-semibold leading-snug">{weakness.issue}</p>
                  <p className="text-sm leading-relaxed text-muted">{weakness.explanation}</p>
                  {weakness.evidence ? <EvidenceQuote text={weakness.evidence} /> : null}
                  <SourceChips keys={weakness.sources} sources={sources} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="What a visitor can't find out" icon={<CircleHelp aria-hidden="true" className="size-4" />}>
          <SimpleList items={profile.missingInformation} empty="Nothing important seems to be missing." />
        </Panel>

        <Panel title="Uncertainties and assumptions">
          <SimpleList items={profile.uncertainties} empty="No major uncertainties were flagged." />
        </Panel>
      </div>

      <div className="mt-6 rounded-[1.5rem] border border-dashed border-sand-deep px-5 py-4 sm:px-6">
        <h3 className="font-mono text-xs uppercase tracking-[0.08em] text-muted">Pages we read</h3>
        <ul className="mt-2 flex flex-col gap-1.5 text-sm">
          {sourceList.map((source) => (
            <li key={source.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{sourceLabel(source)}</span>
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="min-w-0 truncate text-muted underline decoration-sand-deep underline-offset-4 hover:decoration-ink"
              >
                {source.url}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Legend() {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted">
      <span>How to read this:</span>
      <BasisBadge basis="observed" />
      <BasisBadge basis="inferred" />
      <BasisBadge basis="unknown" />
      <BasisBadge basis="recommendation" />
    </div>
  );
}

function Panel({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <article className="rounded-[1.5rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-6">
      <h3 className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
        {icon}
        {title}
      </h3>
      <div className="mt-4">{children}</div>
    </article>
  );
}

function FactRow({ label, fact, sources }: { label: string; fact: Fact; sources: SourceMap }) {
  return (
    <div className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
      <dt className="flex items-center justify-between gap-3">
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted">{label}</span>
        <BasisBadge basis={fact.basis} />
      </dt>
      <dd className="flex flex-col gap-1.5">
        {fact.value ? <p className="leading-relaxed">{fact.value}</p> : <Empty>Not stated on your website.</Empty>}
        {fact.evidence ? <EvidenceQuote text={fact.evidence} /> : null}
        <SourceChips keys={fact.sources} sources={sources} />
      </dd>
    </div>
  );
}

function ItemList({ items, sources, empty }: { items: Item[]; sources: SourceMap; empty: string }) {
  if (items.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.value} className="flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-3">
            <p className="leading-snug">{item.value}</p>
            <BasisBadge basis={item.basis} />
          </div>
          {item.evidence ? <EvidenceQuote text={item.evidence} /> : null}
          <SourceChips keys={item.sources} sources={sources} />
        </li>
      ))}
    </ul>
  );
}

function SimpleList({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2 leading-relaxed">
          <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-sand-deep" />
          {item}
        </li>
      ))}
    </ul>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted italic">{children}</p>;
}
