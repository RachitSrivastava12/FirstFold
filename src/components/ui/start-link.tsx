"use client";

import type { MouseEvent, ReactNode } from "react";
import { cn, PRIMARY_INPUT_ID, START_ANCHOR } from "@/lib/utils";

type StartLinkProps = {
  children: ReactNode;
  className?: string;
  onNavigate?: () => void;
};

/**
 * Takes the visitor to the hero URL field and puts the cursor in it.
 * It's a real link to #start, so it still works before JavaScript loads.
 */
export function StartLink({ children, className, onNavigate }: StartLinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    const input = document.getElementById(PRIMARY_INPUT_ID);
    if (!(input instanceof HTMLInputElement)) return;
    event.preventDefault();
    onNavigate?.();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    input.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    input.focus({ preventScroll: true });
    history.replaceState(null, "", `#${START_ANCHOR}`);
  }

  return (
    <a href={`#${START_ANCHOR}`} onClick={handleClick} className={cn(className)}>
      {children}
    </a>
  );
}
