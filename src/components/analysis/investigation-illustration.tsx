"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  CustomersDrawing,
  GrowthDrawing,
  IntelligenceDrawing,
  MarketDrawing,
  Tile,
} from "@/components/landing/hero-illustrations";
import { CurvedArrow } from "@/components/ui/scribbles";
import { cn } from "@/lib/utils";

/**
 * FirstFold investigating the founder's website: a magnifier scans a
 * hand-drawn browser window while work is genuinely in progress. Tiles appear
 * only when the stage they stand for has actually completed; the stages that
 * don't exist yet sit as dashed placeholders.
 */

export type IllustrationPhase = "reading" | "understanding" | "customers" | "complete" | "failed";

type Props = {
  phase: IllustrationPhase;
  domain: string;
  productDone: boolean;
  customersDone: boolean;
};

const stroke = {
  stroke: "currentColor",
  strokeWidth: 2.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
} as const;

const pop = {
  initial: { opacity: 0, scale: 0.6, rotate: 0 },
  exit: { opacity: 0, scale: 0.6 },
  transition: { type: "spring", stiffness: 380, damping: 18 },
} as const;

export function InvestigationIllustration({ phase, domain, productDone, customersDone }: Props) {
  const reduceMotion = useReducedMotion();
  const working = phase === "reading" || phase === "understanding" || phase === "customers";
  const scanning = working && !reduceMotion;
  const note =
    phase === "failed" ? "hmm, stuck here" : phase === "complete" ? "got it!" : phase === "reading" ? "reading…" : "thinking…";

  return (
    <div aria-hidden="true" className="relative mx-auto aspect-[21/16] w-full max-w-[26rem] select-none">
      {/* Hand-written running commentary */}
      <AnimatePresence mode="wait">
        <motion.p
          key={note}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
          className={cn(
            "absolute top-0 left-[4%] z-10 flex -rotate-6 items-start gap-1 font-hand text-2xl font-bold",
            phase === "failed" ? "text-coral" : "text-ink",
          )}
        >
          {note}
          <CurvedArrow className="mt-3 w-9 rotate-12 text-scribble" />
        </motion.p>
      </AnimatePresence>

      {/* The website being read */}
      <div className="absolute inset-x-[12%] top-[14%] bottom-[12%] -rotate-2">
        <svg viewBox="0 0 280 200" className="size-full overflow-visible text-ink">
          <rect x="2" y="2" width="276" height="196" rx="16" {...stroke} className="fill-white" />
          <path d="M2 30h276" {...stroke} />
          <circle cx="20" cy="16" r="4" className="fill-coral" />
          <circle cx="34" cy="16" r="4" className="fill-sun" />
          <circle cx="48" cy="16" r="4" className="fill-leaf" />
          <rect x="66" y="9" width="150" height="14" rx="7" className="fill-sand" />
          <text x="76" y="20" className="fill-muted font-mono text-[9px]">
            {domain.length > 24 ? `${domain.slice(0, 23)}…` : domain}
          </text>

          {/* Headline: gets the yellow highlighter once the product is understood */}
          <motion.path
            d="M24 58h132"
            stroke="var(--color-sun)"
            strokeWidth="13"
            strokeLinecap="round"
            initial={false}
            animate={{ pathLength: productDone ? 1 : 0, opacity: productDone ? 1 : 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.6, ease: [0.65, 0, 0.35, 1] }}
          />
          <path d="M24 58h132" {...stroke} strokeWidth="5" />
          <path d="M24 78h96" {...stroke} strokeWidth="3" className="text-faint" />
          <rect x="24" y="94" width="58" height="18" rx="9" className="fill-ink" />
          <path d="M24 136h70M24 150h56M24 164h64" {...stroke} strokeWidth="2.4" className="text-sand-deep" />
          <rect x="164" y="48" width="92" height="70" rx="10" {...stroke} strokeWidth="2" className="fill-sun-soft" />
          <path d="m182 104 18-24 14 16 10-10 16 18" {...stroke} strokeWidth="2" />
          <path d="M112 136h70M112 150h56M112 164h64M200 136h56M200 150h44" {...stroke} strokeWidth="2.4" className="text-sand-deep" />

          {/* Magnifier: scans only while a stage is genuinely running */}
          <motion.g
            initial={false}
            animate={
              scanning
                ? { x: [0, 120, 150, 40, 0], y: [0, 6, 70, 84, 0] }
                : { x: phase === "complete" ? 150 : 60, y: phase === "complete" ? 4 : 40 }
            }
            transition={
              scanning
                ? { duration: 7, ease: "easeInOut", repeat: Infinity }
                : { type: "spring", stiffness: 120, damping: 16 }
            }
          >
            <circle cx="70" cy="70" r="26" {...stroke} strokeWidth="4" className="fill-sun-soft/80" />
            <path d="M58 60a14 14 0 0 1 12-5" {...stroke} strokeWidth="2.4" />
            <path d="m89 89 20 20" {...stroke} strokeWidth="8" />
          </motion.g>
        </svg>
      </div>

      {/* Product intelligence: real once stage 2 completes */}
      <div className="absolute top-[2%] right-[4%]">
        <AnimatePresence>
          {productDone ? (
            <motion.span key="product" {...pop} animate={{ opacity: 1, scale: 1, rotate: 8 }} className="block">
              <Tile className="bg-ink text-cream">
                <IntelligenceDrawing />
              </Tile>
            </motion.span>
          ) : (
            <PlaceholderTile key="product-placeholder" className="rotate-6" />
          )}
        </AnimatePresence>
      </div>

      {/* Customers: real once stage 3 completes */}
      <div className="absolute bottom-[2%] left-[2%]">
        <AnimatePresence>
          {customersDone ? (
            <motion.span key="customers" {...pop} animate={{ opacity: 1, scale: 1, rotate: -9 }} className="block">
              <Tile className="bg-sun-soft text-ink">
                <CustomersDrawing />
              </Tile>
            </motion.span>
          ) : (
            <PlaceholderTile key="customers-placeholder" className="-rotate-6" />
          )}
        </AnimatePresence>
      </div>

      {/* Stages that aren't built yet stay as faint outlines */}
      <div className="absolute right-[2%] bottom-[4%] flex gap-2 opacity-45">
        <Tile size="sm" className="rotate-3 border-dashed bg-transparent text-faint shadow-none">
          <MarketDrawing />
        </Tile>
        <Tile size="sm" className="-rotate-3 border-dashed bg-transparent text-faint shadow-none">
          <GrowthDrawing />
        </Tile>
      </div>
    </div>
  );
}

function PlaceholderTile({ className }: { className?: string }) {
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={cn(
        "block size-14 rounded-[1.05rem] border-2 border-dashed border-sand-deep sm:size-[4.25rem] sm:rounded-[1.25rem]",
        className,
      )}
    />
  );
}
