import { cn } from "@/lib/utils";

/** Marks example content so nobody mistakes it for a real customer result. */
export function IllustrativeLabel({
  children = "Illustrative example",
  className,
}: {
  children?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-dashed border-sand-deep bg-cream px-2.5 py-1 font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted",
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-coral" />
      {children}
    </span>
  );
}
