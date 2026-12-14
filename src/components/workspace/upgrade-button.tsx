"use client";
import { useState } from "react";

export function UpgradeButton({ analysisId, label = "Unlock Founder Pass · $19", tone = "dark" }: { analysisId: string; label?: string; tone?: "dark" | "light" | "link" }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <div>
    <button type="button" disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try {
        const response = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ analysisId }) });
        const body = await response.json();
        if (!response.ok || !body.url) throw new Error(body?.error?.message ?? "Checkout unavailable");
        window.location.assign(body.url);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Checkout unavailable"); setBusy(false); }
    }} className={tone === "link" ? "text-sm font-bold underline decoration-sun decoration-2 underline-offset-4 disabled:opacity-50" : tone === "light" ? "rounded-full bg-sun px-5 py-3 text-sm font-bold text-ink hover:bg-white disabled:opacity-50" : "rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream disabled:opacity-50"}>{busy ? "Opening secure checkout…" : label}</button>
    {error && <p role="alert" className="mt-2 max-w-[17rem] text-sm text-coral">{error}</p>}
  </div>;
}
