"use client";
import { useEffect, useState } from "react";

export function PaymentStatus({ analysisId }: { analysisId: string }) {
  const [status, setStatus] = useState<"pending" | "confirmed" | "delayed">("pending");
  useEffect(() => {
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const response = await fetch(`/api/analyses/${analysisId}/opportunities`, { cache: "no-store" });
        const body = await response.json();
        if (body.entitlement?.founderPass) { setStatus("confirmed"); clearInterval(timer); }
        else if (attempts >= 15) { setStatus("delayed"); clearInterval(timer); }
      } catch { if (attempts >= 15) { setStatus("delayed"); clearInterval(timer); } }
    }, 2000);
    return () => clearInterval(timer);
  }, [analysisId]);
  return <div role="status" className="rounded-xl border border-sun bg-sun-soft p-4 text-sm">{status === "confirmed" ? "Founder Pass is active. Refresh to see your credits and unlocked pages." : status === "pending" ? "Waiting for Stripe to confirm payment. Access appears after confirmation." : "Payment has not been confirmed here yet. Check your Stripe receipt and refresh this page."}</div>;
}
