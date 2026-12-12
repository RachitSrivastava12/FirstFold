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
    name: "Free discovery",
    price: "$0",
    cadence: "no card needed",
    summary: "See what FirstFold makes of your product before you spend anything.",
    features: [
      "Product understanding",
      "Your primary ideal customer profile",
      "Three conversion findings",
      "One product improvement opportunity",
      "A preview of customer discovery",
      "A preview of your improved hero section",
    ],
    cta: "Analyse my website",
    featured: false,
  },
  {
    name: "Complete Growth Report",
    price: "$19",
    cadence: "one-time",
    summary: "Everything FirstFold finds, ready to act on.",
    lead: "Everything in Free, plus",
    features: [
      "Complete customer discovery",
      "Evidence-backed potential customer matches",
      "Personalised outreach suggestions",
      "Competitor intelligence",
      "Detailed product recommendations",
      "A prioritised growth roadmap",
      "Your full interactive website redesign",
      "Exportable deliverables",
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
          title="Start free. Pay once if it’s useful."
          description="Every analysis begins free. If you want the full picture, unlock the complete report for your website. No subscription."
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
