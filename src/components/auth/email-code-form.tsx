"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

type Status = { tone: "info" | "error"; text: string } | null;

async function post(path: string, body: object): Promise<Record<string, unknown>> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? "Something went wrong. Please try again.");
  return data;
}

/** Passwordless email sign-in: one code by email, then verify it here. */
export function EmailCodeForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await post("/api/auth/email", { email });
      setSent(true);
      setStatus({ tone: "info", text: `We sent a sign-in code to ${email}. It expires in about an hour.` });
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const data = await post("/api/auth/verify", { email, code, next });
      const target = typeof data.next === "string" ? data.next : "/workspaces";
      window.location.assign(data.claimed ? `${target}${target.includes("?") ? "&" : "?"}claimed=1` : target);
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "Please try again." });
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {!sent ? (
        <form onSubmit={send} className="space-y-3">
          <label htmlFor="signin-email" className="block text-sm font-semibold">Email</label>
          <input
            id="signin-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            className="min-h-11 w-full rounded-full border border-sand-deep bg-white px-4 text-base"
          />
          <button type="submit" disabled={busy || !email} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-cream disabled:opacity-60">
            {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
            Email me a sign-in code
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          <label htmlFor="signin-code" className="block text-sm font-semibold">Code from your email</label>
          <input
            id="signin-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="[0-9]{6,10}"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder="123456"
            className="min-h-11 w-full rounded-full border border-sand-deep bg-white px-4 font-mono text-base tracking-[0.2em]"
          />
          <button type="submit" disabled={busy || code.length < 6} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-sun px-5 text-sm font-bold text-ink disabled:opacity-60">
            {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
            Verify and sign in
          </button>
          <button type="button" onClick={() => { setSent(false); setCode(""); setStatus(null); }} className="text-sm text-muted underline underline-offset-4">
            Use a different email
          </button>
        </form>
      )}
      {status && <p role={status.tone === "error" ? "alert" : "status"} className={status.tone === "error" ? "text-sm text-red-700" : "text-sm text-muted"}>{status.text}</p>}
    </div>
  );
}
