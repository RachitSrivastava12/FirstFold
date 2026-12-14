import type { ReactNode } from "react";
import { ArrowDown, ArrowRight, Check } from "lucide-react";
import { DemoTabs, type DemoTab } from "@/components/ui/demo-tabs";
import { IllustrativeLabel } from "@/components/ui/illustrative-label";
import { SectionHeading } from "@/components/ui/section-heading";
import {
  conversionFindings,
  customerMatches,
  detectedFeatures,
  exampleProduct,
  headlineRewrite,
  marketSignals,
  strongestSegment,
  understandFacts,
} from "@/lib/example-report";
import type { Fit } from "@/lib/example-report";
import { cn } from "@/lib/utils";

function PanelTitle({ kicker, children }: { kicker: string; children: ReactNode }) {
  return (
    <div className="mb-6">
      <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted">{kicker}</p>
      <h3 className="mt-2 max-w-xl font-display text-2xl font-semibold leading-tight tracking-tight text-balance sm:text-[1.75rem]">
        {children}
      </h3>
    </div>
  );
}

function UnderstandPanel() {
  return (
    <div>
      <PanelTitle kicker="Product understanding">{exampleProduct.summary}</PanelTitle>
      <dl className="grid gap-px overflow-hidden rounded-2xl border border-sand-deep bg-sand-deep sm:grid-cols-2">
        {understandFacts.map((fact) => (
          <div key={fact.label} className="bg-white p-4">
            <dt className="text-sm text-muted">{fact.label}</dt>
            <dd className="mt-1 font-semibold">{fact.value}</dd>
            <dd className="mt-0.5 text-sm text-muted">{fact.note}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-sm text-muted">Features found on the site</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {detectedFeatures.map((feature) => (
          <li key={feature} className="rounded-full bg-sand px-3 py-1.5 text-sm">
            {feature}
          </li>
        ))}
      </ul>
    </div>
  );
}

function FitMark({ fit, intent }: { fit: Fit; intent: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold sm:flex-col sm:items-end">
      <span className={cn("rounded-full px-2.5 py-1", fit === "Asking for help" ? "bg-leaf-soft" : "bg-sun-soft")}>{fit}</span>
      <span className="text-muted">{intent}</span>
    </span>
  );
}

function DiscoverPanel() {
  return (
    <div>
      <PanelTitle kicker="Strongest customer segment">{strongestSegment.title}</PanelTitle>
      <p className="-mt-3 mb-6 max-w-xl leading-relaxed text-muted">{strongestSegment.why}</p>

      <ul className="divide-y divide-sand-deep rounded-2xl border border-sand-deep bg-white">
        {customerMatches.map((match) => (
          <li
            key={match.name}
            tabIndex={0}
            className="group grid gap-1 p-4 outline-none transition-colors hover:bg-sun-soft/40 focus-visible:bg-sun-soft/40 focus-visible:ring-2 focus-visible:ring-ink/30 sm:grid-cols-[1fr_auto] sm:items-start sm:gap-4"
          >
            <div>
              <p className="font-semibold">
                {match.name} <span className="font-normal text-muted">· {match.detail}</span>
              </p>
              <p className="mt-0.5 text-sm text-muted">
                {match.signal} <span className="text-faint">—</span> source: {match.source.toLowerCase()}
              </p>
              {/* The suggested next step: always shown on small screens, revealed on hover or focus on larger ones. */}
              <p className="mt-2 border-l-2 border-sun pl-2 text-sm font-semibold transition-all duration-200 motion-reduce:transition-none sm:max-h-0 sm:overflow-hidden sm:opacity-0 sm:group-hover:max-h-16 sm:group-hover:opacity-100 sm:group-focus-visible:max-h-16 sm:group-focus-visible:opacity-100">
                Next: {match.next}
              </p>
            </div>
            <FitMark fit={match.fit} intent={match.intent} />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">
        Hover a business to see the suggested next step. Fit and buying intent are always shown separately. These businesses are fictional; in a real report every match links to its public source.
      </p>
    </div>
  );
}

function ImprovePanel() {
  return (
    <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr]">
      <div>
        <PanelTitle kicker="Conversion findings">What&apos;s costing Tidyshift signups</PanelTitle>
        <ol className="space-y-4">
          {conversionFindings.map((finding, index) => (
            <li key={finding.title} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sun font-mono text-xs font-semibold"
              >
                {index + 1}
              </span>
              <div>
                <p className="font-semibold leading-snug">{finding.title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted">{finding.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <PanelTitle kicker="Market intelligence">What the market shows</PanelTitle>
        <ul className="space-y-3">
          {marketSignals.map((item) => (
            <li key={item.title} className="rounded-2xl border border-sand-deep bg-white p-4">
              <p className="flex items-center justify-between gap-3 font-semibold leading-snug">
                {item.title}
                <span className="shrink-0 font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted">
                  {item.label}
                </span>
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{item.detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TransformPanel() {
  const { before, after } = headlineRewrite;
  return (
    <div>
      <PanelTitle kicker="Website transformation">Lead with the customer, not the category</PanelTitle>
      <div className="grid items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr]">
        <figure className="rounded-2xl border border-dashed border-sand-deep p-5">
          <figcaption className="font-mono text-xs uppercase tracking-[0.08em] text-muted">Before</figcaption>
          <p className="mt-3 font-display text-xl font-semibold tracking-tight text-muted">{before.headline}</p>
          <p className="mt-2 text-sm text-muted">{before.subline}</p>
        </figure>
        <span aria-hidden="true" className="flex items-center justify-center text-faint">
          <ArrowRight className="size-5 max-lg:rotate-90" />
        </span>
        <figure className="rounded-2xl border border-ink/15 bg-white p-5 shadow-tile">
          <figcaption className="font-mono text-xs uppercase tracking-[0.08em] text-muted">After</figcaption>
          <p className="mt-3 text-sm font-medium text-muted">{after.eyebrow}</p>
          <p className="mt-1 font-display text-xl font-bold leading-tight tracking-tight">{after.headline}</p>
          <p className="mt-2 text-sm text-muted">{after.subline}</p>
        </figure>
      </div>
      <a
        href="#transformation"
        className="group mt-6 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold underline decoration-sun decoration-2 underline-offset-4 hover:decoration-ink"
      >
        See the full redesign
        <ArrowDown aria-hidden="true" className="size-3.5 transition-transform group-hover:translate-y-0.5" />
      </a>
    </div>
  );
}

const tabs: DemoTab[] = [
  { id: "understand", label: "Understand", hint: "What you sell and how it reads", content: <UnderstandPanel /> },
  { id: "discover", label: "Discover", hint: "Who needs it, with evidence", content: <DiscoverPanel /> },
  { id: "improve", label: "Improve", hint: "Site fixes and market signals", content: <ImprovePanel /> },
  { id: "transform", label: "Transform", hint: "A sharper first impression", content: <TransformPanel /> },
];

export function ProductDemo() {
  return (
    <section aria-labelledby="demo-title" id="demo" className="py-20 sm:py-28">
      <div className="page-container">
        <SectionHeading
          id="demo-title"
          eyebrow="Example report"
          title="One URL in. A customer plan out."
          description="Here’s what FirstFold produces for a fictional scheduling tool called Tidyshift. Click through to see each part of the report."
        />

        <div className="mt-12 overflow-hidden rounded-[1.75rem] border border-sand-deep bg-cream shadow-lift">
          <div className="flex flex-wrap items-center gap-3 border-b border-sand-deep bg-sand/60 px-4 py-3 sm:px-5">
            <span aria-hidden="true" className="flex gap-1.5">
              <span className="size-2.5 rounded-full bg-sand-deep" />
              <span className="size-2.5 rounded-full bg-sand-deep" />
              <span className="size-2.5 rounded-full bg-sand-deep" />
            </span>
            <p className="flex min-w-0 items-center gap-2 rounded-full bg-white px-3 py-1 text-sm">
              <span className="text-muted">Report for</span>
              <span className="truncate font-medium">{exampleProduct.domain}</span>
            </p>
            <IllustrativeLabel className="ml-auto">Illustrative · fictional company</IllustrativeLabel>
          </div>
          <DemoTabs tabs={tabs} label="Example report sections" />
        </div>

        <p className="mt-5 flex items-start gap-2 text-sm leading-relaxed text-muted">
          <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-leaf" />
          <span>
            Explorer includes a full website review, one research run and up to three complete opportunities.{" "}
            <a href="#pricing" className="font-semibold text-ink underline decoration-sun decoration-2 underline-offset-4 hover:decoration-ink">
              See what&apos;s in each plan
            </a>
          </span>
        </p>
      </div>
    </section>
  );
}
