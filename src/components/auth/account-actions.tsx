"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

async function post(path: string, body: object = {}) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? "Something went wrong. Please try again.");
}

export function SignOutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await post("/api/auth/signout").catch(() => undefined);
        // A full page load, not a client navigation: it discards this browser's cached copies of private pages.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full reload on sign-out
        window.location.assign("/");
      }}
      className={className ?? "inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-ink px-4 text-sm font-bold hover:bg-sand"}
    >
      {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
      Sign out
    </button>
  );
}

/** Permanent deletion, behind a typed confirmation. */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-bold text-red-700 underline underline-offset-4">
        Delete my account…
      </button>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm text-red-900">
        This permanently deletes your account, every workspace, analysis, research result and saved prospect. It can’t be undone. Unused research credits are lost. Payment records are kept without your name or email; Dodo Payments keeps its own billing records.
      </p>
      <label htmlFor="delete-confirm" className="block text-sm font-semibold text-red-900">Type <span className="font-mono">delete</span> to confirm</label>
      <input id="delete-confirm" value={typed} onChange={(event) => setTyped(event.target.value)} className="min-h-11 w-full max-w-xs rounded-full border border-red-300 bg-white px-4" autoComplete="off" />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={typed !== "delete" || busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await post("/api/auth/delete", { confirm: "delete" });
              // A full page load discards this browser's cached copies of private pages.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full reload after deletion
              window.location.assign("/?deleted=1");
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Please try again.");
              setBusy(false);
            }
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-red-700 px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
          Permanently delete account
        </button>
        <button type="button" onClick={() => { setOpen(false); setTyped(""); }} className="min-h-11 text-sm underline underline-offset-4">Cancel</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  );
}
