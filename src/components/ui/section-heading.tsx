import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SectionHeadingProps = {
  id: string;
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  align?: "left" | "center";
  className?: string;
};

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = "left",
  className,
}: SectionHeadingProps) {
  const centered = align === "center";
  return (
    <div className={cn("max-w-2xl", centered && "mx-auto text-center", className)}>
      <p
        className={cn(
          "flex items-center gap-2.5 text-sm font-medium text-muted",
          centered && "justify-center",
        )}
      >
        <span aria-hidden="true" className="h-[3px] w-5 rounded-full bg-sun" />
        {eyebrow}
      </p>
      <h2
        id={id}
        className="mt-4 font-display text-[clamp(2rem,4.4vw,3.25rem)] font-bold leading-[1.04] tracking-[-0.03em] text-balance"
      >
        {title}
      </h2>
      {description ? (
        <p className="mt-5 text-lg leading-relaxed text-muted text-pretty">{description}</p>
      ) : null}
    </div>
  );
}
