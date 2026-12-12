"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

type CopyState = "idle" | "copied" | "failed";

/** Copies text to the clipboard and says so, visually and to screen readers. */
export function CopyButton({
  text,
  label = "Copy",
  description,
  className,
}: {
  text: string;
  label?: string;
  /** What is being copied, for screen readers, e.g. "suggested headline". */
  description?: string;
  className?: string;
}) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2200);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      // Unavailable outside secure contexts; that lands in the catch.
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-label={description ? `${label}: ${description}` : label}
        className={cn(
          "inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 text-xs font-semibold text-ink transition-[border-color,background-color] hover:border-ink/40",
          state === "copied" && "border-leaf/40 bg-leaf-soft",
          className,
        )}
      >
        {state === "copied" ? (
          <Check aria-hidden="true" className="size-3.5" />
        ) : (
          <Copy aria-hidden="true" className="size-3.5" />
        )}
        {state === "copied" ? "Copied" : state === "failed" ? "Select to copy" : label}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "copied" ? "Copied to clipboard" : state === "failed" ? "Couldn't copy. Select the text and copy it instead." : ""}
      </span>
    </>
  );
}
