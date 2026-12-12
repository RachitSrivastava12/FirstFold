"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { MoveHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

type CompareSliderProps = {
  before: ReactNode;
  after: ReactNode;
  label: string;
  className?: string;
};

const presets = [
  { label: "Before", value: 100 },
  { label: "Split", value: 50 },
  { label: "After", value: 0 },
] as const;

const NARROW_QUERY = "(max-width: 39.99rem)";

function subscribeToNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isNarrow() {
  return window.matchMedia(NARROW_QUERY).matches;
}

/**
 * Before/after comparison. The visible control is a native range input laid
 * over the images, so drag, click, keyboard and screen readers all just work.
 */
export function CompareSlider({ before, after, label, className }: CompareSliderProps) {
  const inputId = useId();
  const [chosen, setPosition] = useState<number | null>(null);
  const narrow = useSyncExternalStore(subscribeToNarrow, isNarrow, () => false);
  // Narrow screens can't show two pages side by side legibly, so start on "After".
  const position = chosen ?? (narrow ? 0 : 50);

  return (
    <div className={className}>
      <div className="relative isolate overflow-hidden rounded-[1.5rem] border border-sand-deep shadow-lift select-none">
        <div className="h-full">{after}</div>
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          {before}
        </div>

        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <input
          id={inputId}
          type="range"
          min={0}
          max={100}
          step={1}
          value={position}
          onChange={(event) => setPosition(Number(event.target.value))}
          aria-valuetext={`Showing ${position}% before, ${100 - position}% after`}
          className="peer absolute inset-0 z-20 h-full w-full cursor-ew-resize appearance-none opacity-0"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-ink"
          style={{ left: `clamp(1.5rem, ${position}%, calc(100% - 1.5rem))` }}
        >
          <span className="absolute top-1/2 left-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-ink bg-sun shadow-tile">
            <MoveHorizontal className="size-5" strokeWidth={2.25} />
          </span>
        </div>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 rounded-[inherit] inset-ring-ink peer-focus-visible:inset-ring-3"
        />
      </div>

      <div className="mt-4 flex justify-center gap-1" role="group" aria-label="Comparison view">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => setPosition(preset.value)}
            aria-pressed={position === preset.value}
            className={cn(
              "min-h-10 rounded-full px-4 text-sm font-medium transition-colors",
              position === preset.value ? "bg-ink text-cream" : "text-muted hover:bg-sand hover:text-ink",
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
