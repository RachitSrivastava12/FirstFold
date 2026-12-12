import { CustomersDrawing, MarketDrawing, Tile } from "@/components/landing/hero-illustrations";
import { Highlight } from "@/components/ui/highlight";
import { WebsiteInput } from "@/components/ui/website-input";

export function FinalCta() {
  return (
    <section aria-labelledby="final-cta-title" className="bg-sand/45 py-24 sm:py-32">
      <div className="page-container flex flex-col items-center text-center">
        <div aria-hidden="true" className="flex items-center gap-3">
          <Tile size="sm" className="-rotate-8 bg-sun-soft text-ink">
            <CustomersDrawing />
          </Tile>
          <svg viewBox="0 0 80 20" fill="none" className="w-16 text-scribble">
            <path d="M3 14c12-10 26-12 38-6s24 6 34-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 5" />
          </svg>
          <Tile size="sm" className="rotate-6 bg-white text-ink">
            <MarketDrawing />
          </Tile>
        </div>

        <h2
          id="final-cta-title"
          className="mt-10 max-w-3xl font-display text-[clamp(2.2rem,5.4vw,4rem)] font-bold leading-[1.04] tracking-[-0.04em] text-balance"
        >
          Your next customer might be <Highlight delayMs={0}>closer</Highlight> than you think.
        </h2>
        <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted text-pretty">
          Paste your website and see who FirstFold finds. Free to start.
        </p>
        <WebsiteInput className="mt-10 max-w-[34rem]" />
      </div>
    </section>
  );
}
