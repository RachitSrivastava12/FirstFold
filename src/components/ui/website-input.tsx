"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Globe, Info, LoaderCircle } from "lucide-react";
import { submitAnalysis, type AnalysisSubmissionResult } from "@/lib/analysis";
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
  | { kind: "result"; result: AnalysisSubmissionResult };

export function WebsiteInput({ inputId, className }: WebsiteInputProps) {
  const generatedId = useId();
  const id = inputId ?? `website-${generatedId}`;
  const errorId = `${id}-error`;
  const statusId = `${id}-status`;

  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.kind === "submitting") return;

    const parsed = parseWebsiteUrl(value);
    if (!parsed.success) {
      setStatus({ kind: "error", message: parsed.error });
      inputRef.current?.focus();
      return;
    }

    setStatus({ kind: "submitting" });
    try {
      const result = await submitAnalysis(parsed.data);
      setStatus({ kind: "result", result });
    } catch {
      setStatus({ kind: "error", message: "Something went wrong. Please try again." });
    }
  }

  const hasError = status.kind === "error";
  const submitting = status.kind === "submitting";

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
              if (status.kind !== "idle" && status.kind !== "submitting") setStatus({ kind: "idle" });
            }}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            className="h-11 w-full min-w-0 bg-transparent text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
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
        <div id={statusId} role="status" aria-live="polite">
          {status.kind === "result" ? <NotConnectedNotice hostname={status.result.website.hostname} /> : null}
        </div>
      </div>
    </form>
  );
}

function NotConnectedNotice({ hostname }: { hostname: string }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-sand px-4 py-3 text-ink">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
      <span>
        <strong className="font-semibold">{hostname}</strong> is a valid address, but live analysis
        isn&apos;t connected yet, so nothing was sent.{" "}
        <a href="#demo" className="font-semibold underline decoration-sun decoration-2 underline-offset-4 hover:decoration-ink">
          See an example report
        </a>{" "}
        in the meantime.
      </span>
    </p>
  );
}
