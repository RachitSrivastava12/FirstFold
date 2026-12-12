import { cn } from "@/lib/utils";

/** The FirstFold mark: a page with its top corner folded, i.e. "the first fold". */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <path
        d="M6 4.5h14.5L27.5 11.5V26a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 26V6A1.5 1.5 0 0 1 6 4.5Z"
        className="fill-sun stroke-ink"
        strokeWidth="2.25"
        strokeLinejoin="round"
      />
      <path
        d="M20.5 4.5v5.5a1.5 1.5 0 0 0 1.5 1.5h5.5"
        className="fill-white stroke-ink"
        strokeWidth="2.25"
        strokeLinejoin="round"
      />
      <path d="M10 18.5h9M10 22.5h5.5" className="stroke-ink" strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className="-rotate-6 transition-transform duration-300 group-hover:rotate-0" />
      <span className="font-display text-[1.15rem] font-bold tracking-tight">FirstFold</span>
    </span>
  );
}
