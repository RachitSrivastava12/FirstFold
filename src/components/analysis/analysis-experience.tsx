"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, CircleCheck, Database, ExternalLink, RotateCcw, WifiOff } from "lucide-react";
import { AnalysisNav } from "@/components/analysis/analysis-nav";
import { CustomerSegments } from "@/components/analysis/customer-segments";
import { Discoveries } from "@/components/analysis/discoveries";
import { toSourceMap } from "@/components/analysis/evidence";
import { InvestigationIllustration, type IllustrationPhase } from "@/components/analysis/investigation-illustration";
import { ProductProfileDetails } from "@/components/analysis/product-profile-details";
import { StageList } from "@/components/analysis/stage-list";
import { buttonStyles } from "@/components/ui/button-styles";
import { Highlight } from "@/components/ui/highlight";
import { advanceAnalysis, ApiError } from "@/lib/analysis";
import { ERROR_CATALOG, isErrorCode } from "@/lib/analysis/errors";
import { STAGES } from "@/lib/analysis/stages";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { cn } from "@/lib/utils";

/**
 * The analysis screen. The browser asks the server to run one stage at a time
 * (POST /advance) and renders whatever state the server returns. If another
 * tab or an earlier request is already running a stage, it polls until that
 * finishes. Nothing on this screen moves unless the backend actually moved.
 */

const POLL_MS = 2500;

type Connection = { kind: "ok" } | { kind: "lost"; message: string; title: string };

function isTerminal(snapshot: AnalysisSnapshot) {
  return snapshot.status === "completed" || snapshot.status === "failed";
}

export function AnalysisExperience({ initial }: { initial: AnalysisSnapshot }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [cycle, setCycle] = useState(0);
  const [connection, setConnection] = useState<Connection>({ kind: "ok" });
  const [retrying, setRetrying] = useState(false);
  const terminal = isTerminal(snapshot);
  const paused = connection.kind === "lost" || retrying;
  const id = snapshot.id;

  // Drive the pipeline: one stage per request until the analysis is done.
  useEffect(() => {
    if (terminal || paused) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    advanceAnalysis(id, { signal: controller.signal })
      .then((result) => {
        setSnapshot(result.analysis);
        if (isTerminal(result.analysis)) return;
        if (result.outcome === "ran") setCycle((value) => value + 1);
        else timer = setTimeout(() => setCycle((value) => value + 1), POLL_MS);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const info = error instanceof ApiError && isErrorCode(error.code) ? ERROR_CATALOG[error.code] : null;
        setConnection({
          kind: "lost",
          title: info?.title ?? "We lost touch with the analysis",
          message: error instanceof ApiError ? error.message : "Check your connection, then continue.",
        });
      });

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [id, cycle, terminal, paused]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      const result = await advanceAnalysis(id, { retry: true });
      setSnapshot(result.analysis);
      setConnection({ kind: "ok" });
      setCycle((value) => value + 1);
    } catch (error) {
      setConnection({
        kind: "lost",
        title: "We couldn't restart the analysis",
        message: error instanceof ApiError ? error.message : "Check your connection and try again.",
      });
    } finally {
      setRetrying(false);
    }
  }, [id]);

  const resume = useCallback(() => {
    setConnection({ kind: "ok" });
    setCycle((value) => value + 1);
  }, []);

  const sources = useMemo(() => toSourceMap(snapshot.sources), [snapshot.sources]);
  const stage = (stageId: string) => snapshot.stages.find((item) => item.id === stageId);
  const productDone = stage("understand_product")?.status === "completed";
  const customersDone = stage("identify_customers")?.status === "completed";
  const failedStage = snapshot.stages.find((item) => item.status === "failed");

  const phase: IllustrationPhase =
    snapshot.status === "failed"
      ? "failed"
      : snapshot.status === "completed"
        ? "complete"
        : snapshot.currentStage === "identify_customers"
          ? "customers"
          : snapshot.currentStage === "understand_product"
            ? "understanding"
            : "reading";

  const productName = snapshot.profile?.productName.value;

  return (
    <>
      <AnalysisNav domain={snapshot.domain} />
      <main id="main" className="page-container pt-10 pb-24 sm:pt-14">
        <ProgressAnnouncer snapshot={snapshot} />

        <section aria-labelledby="analysis-title" className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-16">
          <div>
            <AnimatePresence mode="wait" initial={false}>
              {snapshot.status === "completed" ? (
                <Headline key="done">
                  Here&apos;s what we learned about your <Highlight delayMs={150}>product</Highlight>.
                </Headline>
              ) : (
                <Headline key="working">
                  Getting to know your <Highlight delayMs={350}>product</Highlight>.
                </Headline>
              )}
            </AnimatePresence>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted text-pretty sm:text-xl">
              {snapshot.status === "completed"
                ? productName
                  ? `${productName}, as your website explains it today, and who it could be for.`
                  : "Your product as your website explains it today, and who it could be for."
                : "We're looking beyond your homepage."}
            </p>
            <a
              href={snapshot.normalizedUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full border border-sand-deep bg-white px-4 font-mono text-sm text-ink transition-colors hover:border-ink/40"
            >
              {snapshot.domain}
              <ExternalLink aria-hidden="true" className="size-3.5 text-muted" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>

            <div className="mt-10 max-w-xl rounded-[1.75rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-7">
              <StageList stages={snapshot.stages} />
            </div>
          </div>

          <InvestigationIllustration
            phase={phase}
            domain={snapshot.domain}
            productDone={productDone}
            customersDone={customersDone}
          />
        </section>

        {snapshot.persistence === "memory" ? <MemoryNotice /> : null}

        <AnimatePresence>
          {connection.kind === "lost" ? (
            <StatusCard
              key="connection"
              tone="warning"
              icon={<WifiOff aria-hidden="true" className="size-5" />}
              title={connection.title}
              message={`${connection.message} Your progress so far is saved.`}
              actions={
                <button type="button" onClick={resume} className={buttonStyles.primary}>
                  <RotateCcw aria-hidden="true" className="size-4" />
                  Continue analysis
                </button>
              }
            />
          ) : null}
        </AnimatePresence>

        {failedStage?.error ? (
          <StatusCard
            tone="error"
            title={ERROR_CATALOG[failedStage.error.code]?.title ?? "The analysis stopped"}
            message={
              snapshot.profile
                ? `${failedStage.error.message} Everything we found before this is shown below.`
                : failedStage.error.message
            }
            detail={`Stopped while ${STAGES.find((item) => item.id === failedStage.id)?.label.toLowerCase() ?? "working"}.`}
            actions={
              <>
                {failedStage.error.retryable ? (
                  <button type="button" onClick={retry} disabled={retrying} className={cn(buttonStyles.primary, "disabled:opacity-70")}>
                    <RotateCcw aria-hidden="true" className={cn("size-4", retrying && "animate-spin motion-reduce:animate-none")} />
                    {retrying ? "Restarting…" : "Try again"}
                  </button>
                ) : null}
                <Link href="/#start" className={buttonStyles.secondary}>
                  Try a different website
                </Link>
              </>
            }
          />
        ) : null}

        {snapshot.profile ? <Discoveries profile={snapshot.profile} sources={sources} /> : null}
        {snapshot.customers ? <CustomerSegments customers={snapshot.customers} sources={sources} /> : null}
        {snapshot.profile ? (
          <ProductProfileDetails profile={snapshot.profile} sources={sources} sourceList={snapshot.sources} />
        ) : null}

        {snapshot.status === "completed" ? <CompletionCard /> : null}
      </main>
    </>
  );
}

function Headline({ children }: { children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.h1
      id="analysis-title"
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: -10 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="max-w-2xl font-display text-[clamp(2.4rem,5.6vw,4.2rem)] font-bold leading-[1.02] tracking-[-0.045em] text-balance"
    >
      {children}
    </motion.h1>
  );
}

/** Screen-reader announcements for real stage changes only. */
function ProgressAnnouncer({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const running = snapshot.stages.find((stage) => stage.status === "running");
  const label = running ? STAGES.find((stage) => stage.id === running.id)?.label : null;
  const message =
    snapshot.status === "completed"
      ? "Initial analysis complete. Your product profile and customer insights are ready."
      : snapshot.status === "failed"
        ? "The analysis stopped. Details and a retry option are below."
        : label
          ? `${label}.`
          : "";
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {message}
    </p>
  );
}

function StatusCard({
  tone,
  icon,
  title,
  message,
  detail,
  actions,
}: {
  tone: "error" | "warning";
  icon?: ReactNode;
  title: string;
  message: string;
  detail?: string;
  actions?: ReactNode;
}) {
  return (
    <motion.div
      role={tone === "error" ? "alert" : "status"}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className={cn(
        "mt-10 flex flex-col gap-4 rounded-[1.5rem] border p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6",
        tone === "error" ? "border-coral/40 bg-white" : "border-sun bg-sun-soft/50",
      )}
    >
      <div className="flex gap-3">
        {icon ?? (
          <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 -rotate-6 items-center justify-center rounded-md bg-coral font-hand text-lg font-bold text-white">
            !
          </span>
        )}
        <div>
          <p className="font-display text-lg font-bold tracking-tight">{title}</p>
          <p className="mt-1 max-w-2xl leading-relaxed text-muted">{message}</p>
          {detail ? <p className="mt-1 text-sm text-faint">{detail}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </motion.div>
  );
}

function MemoryNotice() {
  return (
    <p className="mt-8 flex max-w-2xl items-start gap-2 rounded-2xl border border-dashed border-sand-deep px-4 py-3 text-sm text-muted">
      <Database aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong className="font-semibold text-ink">Development mode:</strong> Supabase isn&apos;t configured, so this
        analysis lives in this server&apos;s memory and disappears when it restarts.
      </span>
    </p>
  );
}

function CompletionCard() {
  return (
    <section
      aria-labelledby="complete-title"
      className="mt-16 flex flex-col items-start gap-6 rounded-[1.75rem] bg-ink p-6 text-cream sm:mt-20 sm:flex-row sm:items-center sm:justify-between sm:p-9"
    >
      <div className="flex gap-4">
        <CircleCheck aria-hidden="true" className="mt-1 size-6 shrink-0 text-sun" />
        <div>
          <h2 id="complete-title" className="font-display text-2xl font-bold tracking-tight">
            Initial analysis complete
          </h2>
          <p className="mt-2 max-w-xl leading-relaxed text-cream/75">
            Market research, growth opportunities and your website transformation are the next stages we&apos;re
            building. They&apos;ll start from the profile above.
          </p>
        </div>
      </div>
      <Link
        href="/#start"
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-sun px-5 text-[0.9375rem] font-semibold text-ink transition-transform duration-200 active:scale-[0.98]"
      >
        Analyse another website
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </section>
  );
}
