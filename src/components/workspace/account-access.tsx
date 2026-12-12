"use client";
import { useState } from "react";

export function AccountAccess() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(path: string, body: object) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? "Please try again");
      if (path.endsWith("start")) { setSent(true); setMessage("Check your email for a sign-in code."); }
      else { setMessage("Account linked. Your workspace can now be recovered with this email."); window.location.reload(); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again"); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-sand-deep bg-white p-5"><h2 className="font-display text-xl font-bold">Keep access to your workspace</h2><p className="mt-1 text-sm text-muted">Verify an email so you can return from another browser. No password needed.</p><div className="mt-4 flex flex-wrap gap-2"><input aria-label="Email for account access" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" className="min-h-11 min-w-56 flex-1 rounded-full border border-sand-deep px-4"/><button disabled={busy} onClick={() => void submit("/api/account/start", { email })} className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream">Send code</button></div>{sent && <div className="mt-3 flex flex-wrap gap-2"><input aria-label="Email verification code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Code from email" className="min-h-11 min-w-40 flex-1 rounded-full border border-sand-deep px-4"/><button disabled={busy} onClick={() => void submit("/api/account/verify", { email, code })} className="rounded-full bg-sun px-4 py-2 text-sm font-bold">Verify email</button></div>}{message && <p role="status" className="mt-3 text-sm">{message}</p>}</section>;
}
