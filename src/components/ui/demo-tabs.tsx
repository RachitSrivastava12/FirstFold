"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { cn } from "@/lib/utils";

export type DemoTab = {
  id: string;
  label: string;
  hint: string;
  content: ReactNode;
};

/** Accessible tabs (WAI-ARIA pattern) with a sliding marker and a soft crossfade. */
export function DemoTabs({ tabs, label }: { tabs: DemoTab[]; label: string }) {
  const baseId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = tabs[activeIndex];

  function select(index: number) {
    const next = (index + tabs.length) % tabs.length;
    setActiveIndex(next);
    tabRefs.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const keys: Record<string, () => void> = {
      ArrowRight: () => select(activeIndex + 1),
      ArrowDown: () => select(activeIndex + 1),
      ArrowLeft: () => select(activeIndex - 1),
      ArrowUp: () => select(activeIndex - 1),
      Home: () => select(0),
      End: () => select(tabs.length - 1),
    };
    const action = keys[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid md:grid-cols-[15rem_1fr]">
        <div
          role="tablist"
          aria-label={label}
          className="grid grid-cols-4 gap-1 border-b border-sand-deep p-1.5 md:flex md:flex-col md:border-r md:border-b-0 md:p-3"
        >
          {tabs.map((tab, index) => {
            const selected = index === activeIndex;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveIndex(index)}
                onKeyDown={onKeyDown}
                className={cn(
                  "relative flex min-h-11 items-center justify-center gap-3 rounded-xl px-1 py-2.5 text-center transition-colors md:w-full md:items-start md:justify-start md:px-3 md:py-3 md:text-left",
                  selected ? "text-ink" : "text-muted hover:bg-sand/70 hover:text-ink",
                )}
              >
                {selected ? (
                  <motion.span
                    layoutId={`${baseId}-marker`}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl border border-ink/10 bg-white shadow-tile"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative mt-0.5 hidden font-mono text-xs md:block",
                    selected ? "text-ink" : "text-faint",
                  )}
                >
                  0{index + 1}
                </span>
                <span className="relative">
                  <span className="block font-display text-[0.8125rem] font-semibold tracking-tight sm:text-base">{tab.label}</span>
                  <span className="mt-0.5 hidden text-sm leading-snug text-muted md:block">{tab.hint}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`${baseId}-panel`}
          aria-labelledby={`${baseId}-tab-${active.id}`}
          tabIndex={0}
          className="relative min-h-[27rem] rounded-b-[inherit] p-5 focus-visible:outline-offset-[-4px] sm:p-8"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {active.content}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
