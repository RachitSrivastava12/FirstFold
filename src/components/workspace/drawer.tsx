"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A side panel built on the native <dialog>: focus is trapped and restored,
 * Escape closes it, and the page behind is inert. Clicking the backdrop
 * closes it too.
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  side = "right",
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  side?: "right" | "center";
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal?.();
    if (!open && element.open) element.close?.();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="drawer-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "m-0 max-h-none max-w-none bg-transparent p-0 backdrop:bg-ink/35 backdrop:backdrop-blur-[2px]",
        side === "right" ? "ml-auto h-dvh w-full sm:w-[min(32rem,100vw)]" : "m-auto h-auto max-h-[92dvh] w-[min(72rem,96vw)]",
      )}
    >
      {open ? (
        <div
          className={cn(
            "flex h-full flex-col overflow-hidden bg-cream text-ink shadow-lift",
            side === "right" ? "border-l border-sand-deep" : "rounded-[1.25rem] border border-sand-deep",
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-sand-deep/70 px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 id="drawer-title" className="font-display text-lg font-bold tracking-tight">
                {title}
              </h2>
              {description ? <p className="mt-0.5 text-sm text-muted text-pretty">{description}</p> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
