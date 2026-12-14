"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, Clock3, LoaderCircle, X } from "lucide-react";
import { ERROR_CATALOG } from "@/lib/analysis/errors";
import { STAGES } from "@/lib/analysis/stages";
import type { StageView } from "@/lib/analysis/types";
import { cn } from "@/lib/utils";

/**
 * The stages this screen runs and their real backend status. Times come from the server's
 * stage timestamps; nothing here advances on a timer.
 */

function seconds(from: string, to: number): number {
  return Math.max(0, Math.round((to - new Date(from).getTime()) / 1000));
}

/** The current time, ticking while `active`. Null until mounted, so server and client render the same markup. */
function useNow(active: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    if (!active) return () => clearTimeout(first);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active]);
  return now;
}

const STATUS_TEXT = {
  pending: "Waiting",
  running: "In progress",
  completed: "Complete",
  failed: "Didn't finish",
  unavailable: "Not yet available",
} as const;

export function StageList({ stages }: { stages: StageView[] }) {
  const anyRunning = stages.some((stage) => stage.status === "running");
  const now = useNow(anyRunning);

  // Customer and market research is a separate step the founder starts in the workspace,
  // so only the stages this screen actually runs are listed.
  const shown = STAGES.filter((definition) => {
    const stage = stages.find((item) => item.id === definition.id);
    return stage && stage.status !== "unavailable";
  });

  return (
    <>
    <ol aria-label="Analysis progress" className="relative flex flex-col">
      {shown.map((definition, index) => {
        const stage = stages.find((item) => item.id === definition.id);
        if (!stage) return null;
        const isLast = index === shown.length - 1;
        let timing: string | null = null;
        if (stage.status === "running" && stage.startedAt && now !== null) timing = `${seconds(stage.startedAt, now)}s`;
        if (stage.status === "completed" && stage.startedAt && stage.completedAt) {
          timing = `${seconds(stage.startedAt, new Date(stage.completedAt).getTime())}s`;
        }

        return (
          <li
            key={definition.id}
            className="relative flex gap-3.5 pb-4 last:pb-0"
            aria-current={stage.status === "running" ? "step" : undefined}
          >
            {!isLast ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-8 bottom-0 left-[0.9375rem] w-px",
                  stage.status === "completed" ? "bg-ink/25" : "border-l border-dashed border-sand-deep",
                )}
              />
            ) : null}
            <StageIcon status={stage.status} />
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p
                  className={cn(
                    "font-medium leading-snug",
                    stage.status === "unavailable" || stage.status === "pending" ? "text-muted" : "text-ink",
                    stage.status === "running" && "font-semibold",
                  )}
                >
                  {definition.label}
                </p>
                <p className="flex items-center gap-2 font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-muted">
                  {stage.status === "unavailable" ? (
                    <span className="rounded-full border border-dashed border-sand-deep px-2 py-0.5">Not yet available</span>
                  ) : (
                    <>
                      <span className="sr-only">{STATUS_TEXT[stage.status]}</span>
                      {timing ? <span aria-hidden="true">{timing}</span> : null}
                    </>
                  )}
                </p>
              </div>
              {stage.status === "failed" && stage.error ? (
                <p className="mt-1 text-sm text-danger">{ERROR_CATALOG[stage.error.code]?.title ?? stage.error.message}</p>
              ) : null}
              {stage.status === "running" && stage.attempts > 1 ? (
                <p className="mt-1 text-sm text-muted">Trying again (attempt {stage.attempts}).</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
    <p className="mt-4 border-t border-dashed border-sand-deep pt-3 text-sm text-muted">
      <strong className="font-semibold text-ink">Next, in your workspace:</strong> start customer research to find named prospects, competitors and pricing, each checked against its source.
    </p>
    </>
  );
}

function StageIcon({ status }: { status: StageView["status"] }) {
  const reduceMotion = useReducedMotion();
  const base = "relative z-10 flex size-[1.875rem] shrink-0 items-center justify-center rounded-full";

  switch (status) {
    case "completed":
      return (
        <motion.span
          initial={reduceMotion ? false : { scale: 0.5 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 16 }}
          className={cn(base, "bg-leaf text-white")}
        >
          <Check aria-hidden="true" className="size-4" strokeWidth={3} />
        </motion.span>
      );
    case "running":
      return (
        <span className={cn(base, "bg-sun text-ink ring-4 ring-sun-soft")}>
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={2.6} />
        </span>
      );
    case "failed":
      return (
        <span className={cn(base, "bg-coral text-white")}>
          <X aria-hidden="true" className="size-4" strokeWidth={3} />
        </span>
      );
    case "unavailable":
      return (
        <span className={cn(base, "border border-dashed border-sand-deep bg-cream text-faint")}>
          <Clock3 aria-hidden="true" className="size-3.5" strokeWidth={2} />
        </span>
      );
    default:
      return <span className={cn(base, "border-2 border-sand-deep bg-white")} />;
  }
}
