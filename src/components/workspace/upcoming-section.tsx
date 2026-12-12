import Link from "next/link";
import { ArrowRight, Check, Circle } from "lucide-react";
import { SectionTile } from "@/components/workspace/section-art";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { plural } from "@/lib/workspace/format";
import { workspaceHref, type SectionSlug } from "@/lib/workspace/sections";
import { cn } from "@/lib/utils";

type UpcomingCopy = {
  intro: string;
  answers: string[];
  /** Where to send the founder in the meantime. */
  next: { slug: SectionSlug; label: string };
};

export const UPCOMING: Record<"market" | "growth", UpcomingCopy> = {
  market: {
    intro:
      "Market Opportunities will look outside your website: who you compete with, how they position themselves, and where demand is going unmet. Every finding will link to the public source it came from.",
    answers: [
      "Which direct and indirect competitors your customers compare you with",
      "How their positioning and pricing differ from yours",
      "Gaps and underserved groups worth going after first",
    ],
    next: { slug: "product", label: "Review your positioning" },
  },
  growth: {
    intro:
      "Growth Plan will turn everything FirstFold learns into a prioritised 30-day plan: which customers to approach, where to find them, what to say, and what to change on your website first.",
    answers: [
      "The one or two customer groups to focus on this month",
      "Week-by-week actions, each tied to a finding you can inspect",
      "How you'll know whether each action is working",
    ],
    next: { slug: "website", label: "Start with what to fix first" },
  },
};

/**
 * An intentional "not yet" page. It explains what the section will do and
 * shows, from this analysis's real data, which groundwork is already in place.
 * No sample output, no waitlist button that doesn't do anything.
 */
export function UpcomingSection({ slug, snapshot }: { slug: "market" | "growth"; snapshot: AnalysisSnapshot }) {
  const copy = UPCOMING[slug];
  const groundwork = [
    { label: "Website review", ready: Boolean(snapshot.website) },
    { label: "Product profile", ready: Boolean(snapshot.profile) },
    {
      label: snapshot.customers ? `Customer hypotheses (${plural(snapshot.customers.segments.length, "group")})` : "Customer hypotheses",
      ready: Boolean(snapshot.customers),
    },
    { label: slug === "market" ? "Market research" : "Market research and growth planning", ready: false },
  ];

  return (
    <div className="workspace-container py-10 sm:py-14">
      <section
        aria-labelledby="upcoming-title"
        className="grid gap-10 rounded-[1.5rem] border border-sand-deep/80 bg-white p-6 shadow-tile sm:p-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-14"
      >
        <div>
          <p className="flex items-center gap-2 font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-scribble" />
            Not available yet
          </p>
          <h2 id="upcoming-title" className="mt-3 font-display text-[clamp(1.5rem,3vw,1.9rem)] leading-tight font-bold tracking-[-0.03em] text-balance">
            We&apos;re building this next.
          </h2>
          <p className="mt-3 max-w-xl leading-relaxed text-muted text-pretty">{copy.intro}</p>

          <p className="mt-7 font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">What it will answer</p>
          <ul className="mt-3 flex flex-col gap-2.5">
            {copy.answers.map((answer) => (
              <li key={answer} className="flex gap-2.5 leading-relaxed">
                <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-sun" />
                {answer}
              </li>
            ))}
          </ul>

          <Link
            href={workspaceHref(snapshot.id, copy.next.slug)}
            className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 text-[0.9375rem] font-semibold text-cream transition-[background-color,transform] duration-200 hover:bg-ink/85 active:scale-[0.98]"
          >
            {copy.next.label}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <div className="flex flex-col gap-6 lg:border-l lg:border-sand-deep/60 lg:pl-10">
          <div className="relative w-fit">
            <SectionTile slug={slug} size="lg" />
            <span aria-hidden="true" className="absolute -top-3 left-[calc(100%+0.75rem)] -rotate-6 font-hand text-2xl leading-none font-bold whitespace-nowrap text-scribble">
              in the works
            </span>
          </div>
          <div>
            <p className="font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase">It will build on</p>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {groundwork.map((item) => (
                <li key={item.label} className={cn("flex items-center gap-2.5", item.ready ? "text-ink" : "text-muted")}>
                  {item.ready ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-leaf-soft">
                      <Check aria-hidden="true" className="size-3 text-leaf" strokeWidth={3} />
                    </span>
                  ) : (
                    <Circle aria-hidden="true" className="size-5 text-sand-deep" strokeDasharray="3 3" />
                  )}
                  <span>
                    {item.label}
                    <span className="sr-only">{item.ready ? ": ready" : ": not available yet"}</span>
                  </span>
                  {item.ready ? <span className="text-xs text-faint">ready</span> : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
