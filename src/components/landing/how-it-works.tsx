import type { ReactNode } from "react";
import {
  CustomersDrawing,
  GrowthDrawing,
  Tile,
  WebsiteDrawing,
} from "@/components/landing/hero-illustrations";
import { SectionHeading } from "@/components/ui/section-heading";
import { LoopArrow } from "@/components/ui/scribbles";
import { cn } from "@/lib/utils";

type Step = {
  title: string;
  body: string;
  drawing: ReactNode;
  tone: string;
  tilt: string;
};

const steps: Step[] = [
  {
    title: "Enter your website",
    body: "FirstFold reads your site to understand your product, positioning and existing capabilities.",
    drawing: <WebsiteDrawing />,
    tone: "bg-white",
    tilt: "-rotate-6",
  },
  {
    title: "Discover opportunities",
    body: "See your first website findings, then start a focused search for customers, demand and channels.",
    drawing: <CustomersDrawing />,
    tone: "bg-sun-soft",
    tilt: "rotate-3",
  },
  {
    title: "Turn insights into action",
    body: "Check the evidence, choose a next step, and keep promising opportunities in your tracker.",
    drawing: <GrowthDrawing />,
    tone: "bg-leaf-soft",
    tilt: "-rotate-3",
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-title" id="how-it-works" className="border-y border-sand-deep/70 bg-sand/45 py-20 sm:py-28">
      <div className="page-container">
        <SectionHeading
          id="how-title"
          eyebrow="How it works"
          align="center"
          title="From a link to a plan in three steps"
          description="No setup, no integrations, no account to start."
        />

        <ol className="mt-16 grid gap-12 md:grid-cols-3 md:gap-8">
          {steps.map((step, index) => (
            <li key={step.title} className="relative flex flex-col items-center text-center">
              <Tile size="lg" className={cn(step.tone, step.tilt, "text-ink")}>
                {step.drawing}
              </Tile>
              {index < steps.length - 1 ? (
                <LoopArrow className="absolute top-6 left-[calc(50%+4rem)] hidden w-[calc(100%-6rem)] max-w-36 text-scribble md:block" />
              ) : null}
              <p className="mt-6 font-hand text-2xl font-bold text-muted">Step {index + 1}</p>
              <h3 className="mt-1 font-display text-2xl font-semibold tracking-tight">{step.title}</h3>
              <p className="mt-3 max-w-xs leading-relaxed text-muted text-pretty">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
