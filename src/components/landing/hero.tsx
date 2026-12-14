import type { CSSProperties, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { HeroIllustrations } from "@/components/landing/hero-illustrations";
import { Highlight } from "@/components/ui/highlight";
import { CurvedArrow } from "@/components/ui/scribbles";
import { WebsiteInput } from "@/components/ui/website-input";
import { PRIMARY_INPUT_ID, START_ANCHOR } from "@/lib/utils";

function InlineGlyph({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="mr-[0.08em] inline-flex size-[0.7em] -rotate-6 items-center justify-center rounded-[0.2em] border-[0.045em] border-ink bg-white p-[0.08em]"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="size-full">
        {children}
      </svg>
    </span>
  );
}

function delay(ms: number) {
  return { "--reveal-delay": `${ms}ms` } as CSSProperties;
}

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-x-clip pt-14 pb-20 sm:pt-20 sm:pb-24">
      <div className="page-container flex flex-col items-center text-center">
        <HeroIllustrations />

        <h1
          id="hero-title"
          className="reveal mt-12 max-w-6xl font-display text-[clamp(2.4rem,6.1vw,4.6rem)] font-bold leading-[1.02] tracking-[-0.045em] text-balance sm:mt-14"
          style={delay(200)}
        >
          <span className="text-faint">
            You built the{" "}
            <Highlight
              delayMs={550}
              icon={
                <InlineGlyph>
                  <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z" />
                  <path d="M4 8.5 12 13l8-4.5M12 13v7" />
                </InlineGlyph>
              }
            >
              product
            </Highlight>
            .
          </span>{" "}
          <span className="block">
            Now find your{" "}
            <Highlight
              delayMs={850}
              icon={
                <InlineGlyph>
                  <circle cx="12" cy="8.5" r="3.5" />
                  <path d="M5 20c.8-4.2 3.5-6.5 7-6.5s6.2 2.3 7 6.5" />
                </InlineGlyph>
              }
            >
              customers
            </Highlight>
            .
          </span>
        </h1>

        <p
          className="reveal mt-7 max-w-xl text-lg leading-relaxed text-muted text-pretty sm:text-xl"
          style={delay(320)}
        >
          Paste your website. FirstFold turns it into an evidence-backed customer plan: real companies and people who fit, the source behind each one, and your next move.
        </p>

        <div id={START_ANCHOR} className="reveal relative mt-10 w-full max-w-[34rem]" style={delay(420)}>
          <p
            aria-hidden="true"
            className="absolute -left-36 top-0 hidden w-32 rotate-[-8deg] font-hand text-xl font-bold leading-tight text-ink lg:block"
          >
            one link is all it takes
            <CurvedArrow className="ml-16 mt-1 w-10 -rotate-[35deg] text-scribble" />
          </p>
          <WebsiteInput inputId={PRIMARY_INPUT_ID} />
        </div>

        <div
          className="reveal flex flex-col items-center gap-3 text-sm text-muted sm:flex-row sm:gap-5"
          style={delay(500)}
        >
          <p>Free to explore. No credit card required.</p>
          <span aria-hidden="true" className="hidden size-1 rounded-full bg-sand-deep sm:block" />
          <a
            href="/example"
            className="group inline-flex min-h-10 items-center gap-1.5 font-semibold text-ink underline decoration-sun decoration-2 underline-offset-4 transition-colors hover:decoration-ink"
          >
            Open the verified example
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
            />
          </a>
        </div>
      </div>
    </section>
  );
}
