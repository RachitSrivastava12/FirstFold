"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Globe, LoaderCircle } from "lucide-react";
import { ApiError, submitAnalysis } from "@/lib/analysis";
import { parseWebsiteUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

type WebsiteInputProps = {
  /** Give the hero instance PRIMARY_INPUT_ID so other CTAs can focus it. */
  inputId?: string;
  className?: string;
};

type Status =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string }
  | { kind: "navigating"; hostname: string };

export function WebsiteInput({ inputId, className }: WebsiteInputProps) {
  const generatedId = useId();
  const id = inputId ?? `website-${generatedId}`;
  const errorId = `${id}-error`;
  const statusId = `${id}-status`;

  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.kind === "submitting" || status.kind === "navigating") return;

    const parsed = parseWebsiteUrl(value);
    if (!parsed.success) {
      setStatus({ kind: "error", message: parsed.error });
      inputRef.current?.focus();
      return;
    }

    setStatus({ kind: "submitting" });
    try {
      const result = await submitAnalysis(parsed.data);
      // Stay busy until the analysis screen takes over, so a second click can't start another.
      setStatus({ kind: "navigating", hostname: parsed.data.hostname });
      router.push(`/analyse/${result.analysisId}`);
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
      setStatus({ kind: "error", message });
      inputRef.current?.focus();
    }
  }

  const hasError = status.kind === "error";
  const submitting = status.kind === "submitting" || status.kind === "navigating";

  return (
    <form noValidate onSubmit={handleSubmit} className={cn("w-full", className)}>
      <label htmlFor={id} className="sr-only">
        Your website address
      </label>
      <div
        className={cn(
          "flex flex-col gap-2 rounded-[1.75rem] border bg-white p-2 shadow-tile transition-[border-color,box-shadow] duration-200 sm:flex-row sm:items-center sm:rounded-full",
          "focus-within:shadow-lift",
          hasError
            ? "border-coral focus-within:border-coral"
            : "border-sand-deep focus-within:border-ink/50",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-3 sm:pl-4">
          <Globe aria-hidden="true" className="size-[1.125rem] shrink-0 text-faint" strokeWidth={1.75} />
          <input
            ref={inputRef}
            id={id}
            name="website"
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="yourproduct.com"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (status.kind === "error") setStatus({ kind: "idle" });
            }}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            className="h-11 w-full min-w-0 bg-transparent text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting || undefined}
          className="group inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[0.9375rem] font-semibold text-cream transition-[background-color,transform] duration-200 hover:bg-ink/85 active:scale-[0.98] disabled:cursor-progress disabled:opacity-80"
        >
          {submitting ? (
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          ) : null}
          Find opportunities
          <ArrowRight
            aria-hidden="true"
            className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
          />
        </button>
      </div>

      <div className="min-h-6 px-4 pt-2.5 text-left text-sm sm:px-6">
        {hasError ? (
          <p id={errorId} role="alert" className="font-medium text-danger">
            {status.message}
          </p>
        ) : null}
        <div id={statusId} role="status" aria-live="polite" className="text-muted">
          {status.kind === "submitting" ? <p>Checking your website…</p> : null}
          {status.kind === "navigating" ? (
            <p>
              Starting your analysis of <strong className="font-semibold text-ink">{status.hostname}</strong>…
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
