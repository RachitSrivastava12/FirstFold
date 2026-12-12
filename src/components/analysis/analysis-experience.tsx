"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Database, ExternalLink, RotateCcw, WifiOff } from "lucide-react";
import { AnalysisNav } from "@/components/analysis/analysis-nav";
import { InvestigationIllustration, type IllustrationPhase } from "@/components/analysis/investigation-illustration";
import { StageList } from "@/components/analysis/stage-list";
import { buttonStyles } from "@/components/ui/button-styles";
import { Highlight } from "@/components/ui/highlight";
import { advanceAnalysis, ApiError } from "@/lib/analysis";
import { ERROR_CATALOG, isErrorCode } from "@/lib/analysis/errors";
import { STAGES } from "@/lib/analysis/stages";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { cn } from "@/lib/utils";
import { workspaceHref } from "@/lib/workspace/sections";
import { normalizeHeroSpacing } from "@/lib/workspace/website-presentation";

/**
 * The analysis screen. The browser asks the server to run one stage at a time
 * (POST /advance) and renders whatever state the server returns. If another
 * tab or an earlier request is already running a stage, it polls until that
 * finishes. Nothing on this screen moves unless the backend actually moved.
 *
 * Results live in the workspace: when the analysis completes, this screen
 * hands over to Website Analysis.
 */

const POLL_MS = 2500;

type Connection = { kind: "ok" } | { kind: "lost"; message: string; title: string };

function isTerminal(snapshot: AnalysisSnapshot) {
  return snapshot.status === "completed" || snapshot.status === "failed";
}

export function AnalysisExperience({ initial }: { initial: AnalysisSnapshot }) {
  const router = useRouter();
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

  // Hand over to the workspace once, as soon as the analysis is complete.
  const completed = snapshot.status === "completed";
  useEffect(() => {
    if (completed) router.replace(workspaceHref(id));
  }, [completed, id, router]);

  const resume = useCallback(() => {
    setConnection({ kind: "ok" });
    setCycle((value) => value + 1);
  }, []);

  const stage = (stageId: string) => snapshot.stages.find((item) => item.id === stageId);
  const productDone = stage("understand_product")?.status === "completed";
  const pageReadAt = stage("read_website")?.completedAt;
  const pageReadSeconds = pageReadAt ? Math.max(0, Math.round((Date.parse(pageReadAt) - Date.parse(snapshot.createdAt)) / 1000)) : null;
  const firstFindingAt = stage("understand_product")?.completedAt;
  const firstFindingSeconds = firstFindingAt ? Math.max(0, Math.round((Date.parse(firstFindingAt) - Date.parse(snapshot.createdAt)) / 1000)) : null;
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
                ? `Opening your workspace${productName ? ` for ${productName}` : ""}…`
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

            {!productDone && snapshot.homepage && <div className="mt-6 max-w-xl border-l-4 border-sun bg-white p-5 shadow-tile" role="status"><p className="font-mono text-xs uppercase tracking-wider text-scribble">First page finding{pageReadSeconds !== null ? ` · page read in ${pageReadSeconds}s` : ""}</p><h2 className="mt-2 font-display text-lg font-bold">Your homepage opens with</h2><p className="mt-2 text-sm leading-relaxed">“{normalizeHeroSpacing(snapshot.homepage.hero?.headline ?? snapshot.homepage.firstHeading ?? snapshot.homepage.title ?? "No clear headline identified")}”</p><p className="mt-2 text-xs text-muted">This is page text, not a verified product claim. We are checking who it speaks to and what a visitor can do next.</p></div>}
            {productDone && snapshot.profile && <div className="mt-6 max-w-xl rounded-[1.4rem] border border-sun bg-sun-soft p-5" role="status">
              <p className="font-hand text-lg font-bold text-scribble">First useful finding</p>
              <h2 className="mt-1 font-display text-lg font-bold">What {snapshot.profile.productName.value ?? snapshot.domain} says it does</h2>
              <p className="mt-2 text-sm leading-relaxed">{snapshot.profile.valueProposition.value ?? snapshot.profile.description.value ?? "The website does not make its core promise clear yet."}</p>
              {firstFindingSeconds !== null && <p className="mt-2 text-xs text-muted">First finding ready {firstFindingSeconds}s after analysis started.</p>}
              {snapshot.website?.fixes[0] && <p className="mt-3 border-t border-sun pt-3 text-sm"><strong>First change to consider:</strong> {snapshot.website.fixes[0].suggestion}</p>}
              <p className="mt-3 text-xs text-muted">Deeper analysis is still running while this page is open.</p>
            </div>}
            <div className={`${productDone ? "mt-5" : "mt-10"} max-w-xl rounded-[1.75rem] border border-sand-deep/80 bg-white p-5 shadow-tile sm:p-7`}>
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
                ? `${failedStage.error.message} What we found before this is saved in your workspace.`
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
                {snapshot.profile ? (
                  <Link href={workspaceHref(id)} className={buttonStyles.secondary}>
                    See what we found
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : (
                  <Link href="/#start" className={buttonStyles.secondary}>
                    Try a different website
                  </Link>
                )}
              </>
            }
          />
        ) : null}

        {snapshot.status === "completed" ? <HandOver href={workspaceHref(id)} /> : null}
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
      ? "Analysis complete. Opening your workspace."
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

/** Shown for the moment before the redirect lands, and as a fallback link if it doesn't. */
function HandOver({ href }: { href: string }) {
  return (
    <p className="mt-10 flex flex-wrap items-center gap-3 text-muted">
      Your analysis is ready.
      <Link href={href} className={cn(buttonStyles.primary, "min-h-10 text-sm")}>
        Open your workspace
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </p>
  );
}
