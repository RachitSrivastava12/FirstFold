"use client";

import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Globe, LoaderCircle } from "lucide-react";
import { ApiError, submitAnalysis } from "@/lib/analysis";
import { parseWebsiteUrl } from "@/lib/validation";
import { workspaceDomain } from "@/lib/workspace/domain";
import { cn } from "@/lib/utils";

export type ExistingWorkspace = { domain: string; analysisId: string | null; locked: boolean };

type Status = { kind: "idle" } | { kind: "submitting" } | { kind: "navigating"; hostname: string } | { kind: "error"; message: string };

/** The workspace this host would reuse: one per registrable domain, as on the server. */
function findExisting(existing: ExistingWorkspace[], hostname: string): ExistingWorkspace | null {
  const { workspace } = workspaceDomain(hostname);
  return existing.find((item) => workspaceDomain(item.domain).workspace === workspace) ?? null;
}

/**
 * Starts a website review for a signed-in founder. A domain they already
 * have is recognised before anything is sent, so reopening a workspace never
 * uses a slot (the server reuses the workspace either way).
 */
export function NewWorkspaceForm({ existing, slotsLeft }: { existing: ExistingWorkspace[]; slotsLeft: number }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const parsed = useMemo(() => (value.trim() ? parseWebsiteUrl(value) : null), [value]);
  const match = parsed?.success ? findExisting(existing, parsed.data.hostname) : null;
  const blocked = !match && slotsLeft <= 0;
  const busy = status.kind === "submitting" || status.kind === "navigating";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const result = parseWebsiteUrl(value);
    if (!result.success) {
      setStatus({ kind: "error", message: result.error });
      input.current?.focus();
      return;
    }
    const known = findExisting(existing, result.data.hostname);
    if (known?.analysisId) {
      setStatus({ kind: "navigating", hostname: result.data.hostname });
      router.push(`/analyse/${known.analysisId}`);
      return;
    }
    if (blocked) return;
    setStatus({ kind: "submitting" });
    try {
      const created = await submitAnalysis(result.data);
      setStatus({ kind: "navigating", hostname: result.data.hostname });
      router.push(`/analyse/${created.analysisId}`);
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof ApiError ? error.message : "Something went wrong. Please try again." });
      input.current?.focus();
    }
  }

  const error = status.kind === "error" ? status.message : null;
  return (
    <form noValidate onSubmit={submit} className="space-y-3">
      <label htmlFor={id} className="block text-sm font-semibold">Website address</label>
      <div className={cn("flex flex-col gap-2 rounded-[1.5rem] border bg-white p-2 shadow-tile sm:flex-row sm:items-center sm:rounded-full", error ? "border-coral" : "border-sand-deep focus-within:border-ink/50")}>
        <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-3">
          <Globe aria-hidden="true" className="size-[1.125rem] shrink-0 text-faint" strokeWidth={1.75} />
          <input
            ref={input}
            id={id}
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
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-hint`}
            className="h-11 w-full min-w-0 bg-transparent text-base placeholder:text-faint focus:outline-none"
          />
        </div>
        <button type="submit" disabled={busy || (blocked && !!parsed?.success)} aria-busy={busy || undefined} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[0.9375rem] font-semibold text-cream hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-60">
          {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
          {match ? "Open workspace" : "Analyse website"}
          <ArrowRight aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div id={`${id}-hint`} aria-live="polite" className="min-h-6 px-2 text-sm">
        {error ? (
          <p role="alert" className="font-medium text-danger">{error}</p>
        ) : status.kind === "submitting" ? (
          <p className="text-muted">Checking the website…</p>
        ) : status.kind === "navigating" ? (
          <p className="text-muted">Opening <strong className="text-ink">{status.hostname}</strong>…</p>
        ) : match ? (
          <p className="text-muted">You already have a workspace for <strong className="text-ink">{match.domain}</strong>{match.locked ? " (locked, still readable)" : ""}. Opening it doesn’t use a workspace.</p>
        ) : blocked && parsed?.success ? (
          <p className="text-muted">All your workspaces are in use. Open an existing one below{slotsLeft <= 0 ? ", or unlock more with Founder Pass" : ""}.</p>
        ) : (
          <p className="text-muted">The website review takes about a minute. Research starts only when you choose.</p>
        )}
      </div>
      {existing.length > 0 && (
        <div className="pt-2">
          <p className="text-xs font-semibold tracking-wider text-muted uppercase">Your workspaces</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {existing.map((item) => (
              <li key={item.domain}>
                {item.analysisId ? (
                  <Link href={`/analyse/${item.analysisId}`} className="inline-flex min-h-10 items-center rounded-full border border-sand-deep bg-white px-3.5 text-sm font-semibold hover:border-ink/40">{item.domain}</Link>
                ) : (
                  <span className="inline-flex min-h-10 items-center rounded-full border border-dashed border-sand-deep px-3.5 text-sm text-muted">{item.domain}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
