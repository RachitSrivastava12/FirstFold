import { cn } from "@/lib/utils";

type ScribbleProps = { className?: string };

/** Hand-drawn curved arrow, pointing down and to the right. */
export function CurvedArrow({ className }: ScribbleProps) {
  return (
    <svg viewBox="0 0 60 40" fill="none" aria-hidden="true" className={cn("w-14", className)}>
      <path
        d="M4 8c14-6 32-4 40 10 3 5 4 10 4 15"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M41 27.5 48.2 35l5.3-8.6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Loose hand-drawn arrow for linking steps horizontally. */
export function LoopArrow({ className }: ScribbleProps) {
  return (
    <svg viewBox="0 0 120 40" fill="none" aria-hidden="true" className={cn("w-28", className)}>
      <path
        d="M3 26c18-14 38-20 56-12 8 4 6 14-2 12s-6-14 6-17c16-4 34 2 50 14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="1 6"
      />
      <path
        d="m106 15 8.4 8.5-11.8 2.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Uneven hand-drawn underline. */
export function Underline({ className }: ScribbleProps) {
  return (
    <svg viewBox="0 0 120 12" fill="none" aria-hidden="true" preserveAspectRatio="none" className={className}>
      <path
        d="M2 8.5c20-4 46-6 70-4.5 15 1 30 2.5 46 .5"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
