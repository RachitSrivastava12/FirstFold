import Link from "next/link";
import { ArrowLeft, Globe } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";

/** Slim navigation for the analysis screen: brand, what's being analysed, a way home. */
export function AnalysisNav({ domain }: { domain?: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-sand-deep/70 bg-cream/95 backdrop-blur-[2px]">
      <nav aria-label="Analysis" className="page-container flex h-16 items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <Link href="/" className="group -m-1 flex shrink-0 rounded-lg p-1" aria-label="FirstFold home">
            <Logo />
          </Link>
          {domain ? (
            <p className="flex min-w-0 items-center gap-2 border-l border-sand-deep pl-3 text-sm text-muted sm:pl-5">
              <Globe aria-hidden="true" className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
              <span className="hidden sm:inline">Analysing</span>
              <span className="truncate font-semibold text-ink">{domain}</span>
            </p>
          ) : null}
        </div>
        <Link href="/" className={cn(buttonStyles.secondary, "min-h-10 shrink-0 px-4 text-sm")}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span className="hidden sm:inline">Back to home</span>
          <span className="sm:hidden">Home</span>
        </Link>
      </nav>
    </header>
  );
}
