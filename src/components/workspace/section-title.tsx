import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A compact section heading for workspace pages, with optional context on the right. */
export function SectionTitle({
  id,
  children,
  description,
  annotation,
  aside,
  className,
}: {
  id: string;
  children: ReactNode;
  description?: ReactNode;
  /** A short handwritten note, used at most once per page. */
  annotation?: string;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-2", className)}>
      <div className="min-w-0">
        <h2 id={id} className="flex flex-wrap items-baseline gap-x-3 font-display text-[1.3rem] leading-tight font-bold tracking-[-0.02em] sm:text-[1.45rem]">
          {children}
          {annotation ? (
            <span aria-hidden="true" className="-rotate-3 font-hand text-[1.35rem] font-bold tracking-normal text-scribble">
              {annotation}
            </span>
          ) : null}
        </h2>
        {description ? <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted text-pretty">{description}</p> : null}
      </div>
      {aside ? <div className="text-sm">{aside}</div> : null}
    </div>
  );
}

/** A small uppercase label above a value. */
export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase", className)}>{children}</p>;
}
