import { Check } from "lucide-react";
import { buttonStyles } from "@/components/ui/button-styles";
import { SectionHeading } from "@/components/ui/section-heading";
import { CurvedArrow, Underline } from "@/components/ui/scribbles";
import { StartLink } from "@/components/ui/start-link";
import { cn } from "@/lib/utils";

type Plan = {
  name: string;
  price: string;
  cadence: string;
  summary: string;
  lead?: string;
  features: string[];
  cta: string;
  featured: boolean;
};

const plans: Plan[] = [
  {
    name: "Explorer",
    price: "$0",
    cadence: "no card needed",
    summary: "Understand your product and test one real customer search.",
    features: [
      "Website review, no account needed",
      "One workspace with one included research run",
      "Three qualified prospects with evidence and editable drafts",
      "Verified competitors, one pain point and one experiment",
      "Save up to three prospects",
      "A pre-researched example to explore first",
    ],
    cta: "Analyse my website",
    featured: false,
  },
  {
    name: "Founder Pass",
    price: "$19",
    cadence: "one-time",
    summary: "Turn evidence into a focused customer workflow.",
    lead: "Everything in Explorer, plus",
    features: [
      "Five workspaces, each with one included research run",
      "Ten research credits: each one re-runs research in any workspace after its included run",
      "Every qualified prospect from your research",
      "Competitor capabilities and published pricing, quoted from their pages",
      "Every pain point, market gap and experiment",
      "Unlimited saved prospects, drafts and CSV export (fair use)",
    ],
    cta: "Start with a free analysis",
    featured: true,
  },
];

function PlanColumn({ plan }: { plan: Plan }) {
  return (
    <article
      aria-labelledby={`plan-${plan.price}`}
      className={cn(
        "relative flex flex-col rounded-[1.75rem] p-7 sm:p-9",
        plan.featured ? "border-2 border-ink bg-white shadow-lift" : "border border-sand-deep",
      )}
    >
      <h3 id={`plan-${plan.price}`} className="font-display text-xl font-semibold tracking-tight">
        {plan.name}
      </h3>
      <p className="mt-5 flex items-baseline gap-2">
        <span className="relative font-display text-6xl font-bold tracking-[-0.04em]">
          {plan.price}
          {plan.featured ? (
            <Underline className="absolute -bottom-1 left-0 h-3 w-full text-sun" />
          ) : null}
        </span>
        <span className="text-muted">{plan.cadence}</span>
      </p>
      <p className="mt-4 leading-relaxed text-muted">{plan.summary}</p>

      <div className="mt-7 flex-1 border-t border-sand-deep pt-6">
        {plan.lead ? <p className="mb-3 text-sm font-semibold">{plan.lead}</p> : null}
        <ul className="space-y-2.5">
          {plan.features.map((feature) => (
            <li key={feature} className="flex gap-2.5 leading-snug">
              <Check
                aria-hidden="true"
                className={cn("mt-0.5 size-4 shrink-0", plan.featured ? "text-ink" : "text-muted")}
                strokeWidth={2.5}
              />
              {feature}
            </li>
          ))}
        </ul>
      </div>

      <StartLink
        className={cn(plan.featured ? buttonStyles.primary : buttonStyles.secondary, "mt-8 w-full min-h-12")}
      >
        {plan.cta}
      </StartLink>
    </article>
  );
}

export function Pricing() {
  return (
    <section aria-labelledby="pricing-title" id="pricing" className="border-t border-sand-deep/70 py-20 sm:py-28">
      <div className="page-container">
        <SectionHeading
          id="pricing-title"
          eyebrow="Pricing"
          align="center"
          title="Start free. Pay once when you need the full picture."
          description="Founder Pass is $19 once: five workspaces, each with its first research run included, plus ten research credits to run fresh research later. Viewing, saving and exporting never use a credit. No subscription."
        />

        <div className="relative mx-auto mt-14 grid max-w-4xl gap-5 md:grid-cols-2">
          <p
            aria-hidden="true"
            className="absolute top-8 -right-44 hidden w-40 rotate-[4deg] flex-col items-start font-hand text-xl leading-tight font-bold text-ink xl:flex"
          >
            pay after you&apos;ve seen your results
            <CurvedArrow className="mt-2 ml-2 w-10 rotate-[100deg] text-scribble" />
          </p>
          {plans.map((plan) => (
            <PlanColumn key={plan.name} plan={plan} />
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-xl text-center text-sm leading-relaxed text-muted">
          You&apos;ll see your free results first and decide afterwards. Prices in USD. No account
          needed to start.
        </p>
      </div>
    </section>
  );
}
