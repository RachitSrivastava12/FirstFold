import type { ReactNode } from "react";
import { CompareSlider } from "@/components/ui/compare-slider";
import { IllustrativeLabel } from "@/components/ui/illustrative-label";
import { SectionHeading } from "@/components/ui/section-heading";
import { headlineRewrite } from "@/lib/example-report";
import { cn } from "@/lib/utils";

const changes = [
  { title: "Says who it’s for", body: "Names the exact segment, so the right visitors recognise themselves." },
  { title: "Leads with an outcome", body: "Describes the owner’s Sunday-night problem instead of the category." },
  { title: "Asks for less", body: "A free trial replaces a sales call that a $29 product doesn’t need." },
  { title: "Answers objections early", body: "Price and the POS integration are visible before the first scroll." },
] as const;

const mockFrame = "h-[34rem] sm:h-[30rem] w-full overflow-hidden";

function Marker({ n, className }: { n: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute z-10 flex size-6 items-center justify-center rounded-full border-2 border-cream bg-ink font-mono text-[0.6875rem] font-semibold text-sun shadow-tile",
        className,
      )}
    >
      {n}
    </span>
  );
}

function CornerTag({ children, side }: { children: ReactNode; side: "left" | "right" }) {
  return (
    <span
      className={cn(
        "absolute top-3 z-10 rounded-full bg-ink/85 px-2.5 py-1 font-mono text-[0.625rem] uppercase tracking-[0.1em] text-cream",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      {children}
    </span>
  );
}

/* The "before" page is deliberately generic, so it uses its own cool corporate
   greys rather than FirstFold tokens. */
function BeforePage() {
  const { before } = headlineRewrite;
  return (
    <div className={cn(mockFrame, "relative bg-[#eef0f4] text-[#4a5262]")}>
      <CornerTag side="left">Before</CornerTag>
      <div className="flex items-center justify-between px-6 pt-12 pb-4 sm:px-10">
        <span className="text-sm font-bold tracking-[0.25em] text-[#2c3443]">TIDYSHIFT</span>
        <span className="hidden gap-5 text-xs sm:flex">
          <span>Product</span>
          <span>Solutions</span>
          <span>Resources</span>
          <span>Company</span>
        </span>
      </div>
      <div className="grid gap-8 px-6 pt-8 sm:grid-cols-2 sm:px-10 sm:pt-12">
        <div>
          <p className="text-3xl leading-tight font-semibold text-[#2c3443] sm:text-[2.1rem]">{before.headline}</p>
          <p className="mt-4 text-sm leading-relaxed">{before.subline}</p>
          <span className="mt-6 inline-flex rounded-md bg-[#5b6b8c] px-4 py-2.5 text-sm font-medium text-white">
            {before.cta}
          </span>
        </div>
        <div className="hidden h-56 rounded-xl bg-linear-to-br from-[#d8dde7] to-[#c3cad8] p-5 sm:block">
          <div className="h-3 w-1/3 rounded bg-white/60" />
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="h-16 rounded bg-white/50" />
            <div className="h-16 rounded bg-white/50" />
            <div className="h-16 rounded bg-white/50" />
          </div>
          <div className="mt-4 h-20 rounded bg-white/40" />
        </div>
      </div>
    </div>
  );
}

const rota = [
  { day: "Mon", shifts: [[0, 45, "bg-sun"], [55, 95, "bg-sand-deep"]] },
  { day: "Tue", shifts: [[10, 60, "bg-leaf-soft"], [65, 100, "bg-sun"]] },
  { day: "Wed", shifts: [[0, 40, "bg-sand-deep"], [45, 85, "bg-sun"]] },
  { day: "Thu", shifts: [[5, 50, "bg-sun"], [60, 100, "bg-leaf-soft"]] },
  { day: "Fri", shifts: [[0, 55, "bg-leaf-soft"], [58, 100, "bg-sun"]] },
] as const;

function AfterPage() {
  const { after } = headlineRewrite;
  return (
    <div className={cn(mockFrame, "relative isolate bg-cream text-ink")}>
      <CornerTag side="right">After</CornerTag>
      <div className="flex items-center justify-between px-6 pt-12 pb-4 sm:px-10">
        <span className="flex items-center gap-1.5 font-display text-base font-bold tracking-tight">
          <span className="size-4 rounded-[5px] border-2 border-ink bg-leaf-soft" />
          Tidyshift
        </span>
        <span className="flex items-center gap-4 text-xs">
          <span className="hidden sm:inline">Pricing</span>
          <span className="hidden sm:inline">Sign in</span>
          <span className="rounded-full bg-ink px-3 py-1.5 font-semibold text-cream">Start free</span>
        </span>
      </div>
      <div className="grid gap-8 px-6 pt-6 sm:grid-cols-[1fr_1.1fr] sm:px-10 sm:pt-10">
        <div className="sm:order-2 sm:pl-6">
          <p className="relative inline-flex rounded-full bg-leaf-soft px-3 py-1 text-xs font-semibold">
            {after.eyebrow}
            <Marker n={1} className="-top-3 -right-4" />
          </p>
          <p className="relative mt-4 font-display text-[1.9rem] leading-[1.05] font-bold tracking-[-0.03em] sm:text-[2.2rem]">
            {after.headline}
            <Marker n={2} className="-top-3 -left-4" />
          </p>
          <p className="mt-4 text-sm leading-relaxed text-muted">{after.subline}</p>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <span className="relative inline-flex rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-cream">
              {after.cta}
              <Marker n={3} className="-top-3 -right-3" />
            </span>
            <span className="relative text-xs font-medium text-muted">
              {after.proof}
              <Marker n={4} className="-top-5 right-0" />
            </span>
          </div>
        </div>

        <div className="relative hidden pt-2 sm:order-1 sm:block">
          <div className="rounded-2xl border border-ink/10 bg-white p-4 shadow-tile">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Harbour St. · next week</span>
              <span className="text-muted">Labour: on budget</span>
            </div>
            <div className="mt-3 space-y-2">
              {rota.map((row) => (
                <div key={row.day} className="flex items-center gap-2">
                  <span className="w-7 font-mono text-[0.625rem] text-muted">{row.day}</span>
                  <span className="relative h-4 flex-1 rounded bg-cream">
                    {row.shifts.map(([start, end, tone]) => (
                      <span
                        key={start}
                        className={cn("absolute inset-y-0 rounded", tone)}
                        style={{ left: `${start}%`, right: `${100 - end}%` }}
                      />
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="absolute -bottom-6 -left-4 flex rotate-[-2deg] items-center gap-2 rounded-xl bg-ink px-3 py-2 text-xs text-cream shadow-lift">
            <span className="size-2 rounded-full bg-leaf" />
            Maya swapped Sat 7am with Leo
          </div>
        </div>
      </div>
    </div>
  );
}

export function TransformationShowcase() {
  return (
    <section aria-labelledby="transformation-title" id="transformation" className="py-20 sm:py-28">
      <div className="page-container">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <SectionHeading
            id="transformation-title"
            eyebrow="Website transformation"
            title="Generic in. Specific out."
            description="FirstFold suggests a sharper headline, supporting line and call to action for the customers it found, and explains every change. Drag the handle to compare."
          />
          <IllustrativeLabel className="self-start md:self-auto">Illustrative redesign · not a real result</IllustrativeLabel>
        </div>

        <p className="sr-only">
          Before: a generic page headlined “{headlineRewrite.before.headline}” with a “
          {headlineRewrite.before.cta}” button. After: a page for independent cafés headlined “
          {headlineRewrite.after.headline}” with a free trial and visible pricing.
        </p>

        <CompareSlider
          className="mt-12"
          label="Compare the original and redesigned Tidyshift landing page"
          before={<BeforePage />}
          after={<AfterPage />}
        />

        <ol className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {changes.map((change, index) => (
            <li key={change.title} className="border-t border-ink/15 pt-5">
              <span className="flex size-6 items-center justify-center rounded-full bg-ink font-mono text-[0.6875rem] font-semibold text-sun">
                {index + 1}
              </span>
              <h3 className="mt-3 font-display text-lg font-semibold tracking-tight">{change.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{change.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
