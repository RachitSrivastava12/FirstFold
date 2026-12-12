import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { AnalysisExperience } from "@/components/analysis/analysis-experience";
import { AnalysisNav } from "@/components/analysis/analysis-nav";
import { WebsiteDrawing, Tile } from "@/components/landing/hero-illustrations";
import { buttonStyles } from "@/components/ui/button-styles";
import { ERROR_CATALOG, type ErrorCode } from "@/lib/analysis/errors";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { toAppError } from "@/lib/server/app-error";
import { currentOwnerHash } from "@/lib/server/http";
import { getAnalysis } from "@/lib/server/pipeline/service";
import { getStore } from "@/lib/server/store";

export const metadata: Metadata = {
  title: "Your analysis",
  robots: { index: false, follow: false },
};

export default function AnalysePage({ params }: PageProps<"/analyse/[id]">) {
  return (
    <Suspense fallback={<AnalysisLoading />}>
      <AnalysisLoader params={params} />
    </Suspense>
  );
}

/** Loads the analysis on the server so a refresh resumes exactly where it was. */
async function AnalysisLoader({ params }: { params: PageProps<"/analyse/[id]">["params"] }) {
  const { id } = await params;
  const ownerHash = await currentOwnerHash();

  let snapshot: AnalysisSnapshot | null = null;
  let errorCode: ErrorCode = "not_found";
  if (z.uuid().safeParse(id).success && ownerHash) {
    try {
      snapshot = await getAnalysis({ store: getStore() }, id, ownerHash);
    } catch (error) {
      errorCode = toAppError(error).code;
    }
  }

  if (!snapshot) return <AnalysisUnavailable code={errorCode} />;
  return <AnalysisExperience initial={snapshot} />;
}

function AnalysisLoading() {
  return (
    <>
      <AnalysisNav />
      <main id="main" className="page-container pt-10 pb-24 sm:pt-14" aria-busy="true">
        <p className="sr-only" role="status">
          Loading your analysis…
        </p>
        <div aria-hidden="true" className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-16">
          <div>
            <div className="h-12 w-4/5 max-w-xl animate-pulse rounded-2xl bg-sand motion-reduce:animate-none sm:h-16" />
            <div className="mt-4 h-12 w-3/5 max-w-md animate-pulse rounded-2xl bg-sand motion-reduce:animate-none sm:h-16" />
            <div className="mt-6 h-6 w-64 animate-pulse rounded-full bg-sand/70 motion-reduce:animate-none" />
            <div className="mt-10 h-80 max-w-xl animate-pulse rounded-[1.75rem] bg-white shadow-tile motion-reduce:animate-none" />
          </div>
          <div className="mx-auto aspect-[21/16] w-full max-w-[26rem] animate-pulse rounded-[2rem] bg-sand/60 motion-reduce:animate-none" />
        </div>
      </main>
    </>
  );
}

function AnalysisUnavailable({ code }: { code: ErrorCode }) {
  const info = ERROR_CATALOG[code];
  return (
    <>
      <AnalysisNav />
      <main id="main" className="page-container flex flex-col items-center py-24 text-center sm:py-32">
        <Tile size="lg" className="-rotate-6 bg-white text-ink">
          <WebsiteDrawing />
        </Tile>
        <h1 className="mt-10 max-w-xl font-display text-[clamp(2rem,4.6vw,3rem)] font-bold leading-tight tracking-[-0.04em] text-balance">
          {info.title}
        </h1>
        <p className="mt-4 max-w-md text-lg leading-relaxed text-muted text-pretty">
          {code === "not_found"
            ? "Analyses are private to the browser that started them. If you started this one elsewhere, open it there, or start a fresh one."
            : info.message}
        </p>
        <Link href="/#start" className={`${buttonStyles.primary} mt-8`}>
          Start a new analysis
        </Link>
      </main>
    </>
  );
}
