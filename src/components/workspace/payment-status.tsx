"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type State = "checking" | "confirmed" | "pending" | "failed" | "unverified" | "delayed";

/**
 * Shown when the founder returns from checkout. It never grants anything: it
 * asks the server to verify the payment with Dodo (the same checks as the
 * webhook) and refreshes the workspace once the server confirms.
 */
export function PaymentStatus({ analysisId, paymentId }: { analysisId: string; paymentId: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<State>("checking");
  const [refreshes, setRefreshes] = useState<number | null>(null);

  useEffect(() => {
    let attempts = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      attempts += 1;
      let next: State = "pending";
      try {
        const response = paymentId
          ? await fetch("/api/payments/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ analysisId, paymentId }) })
          : await fetch(`/api/analyses/${analysisId}/opportunities`, { cache: "no-store" });
        const body = await response.json();
        if (paymentId) next = body.state ?? "pending";
        else next = body.entitlement?.founderPass ? "confirmed" : "pending";
        if (typeof body.entitlement?.refreshesRemaining === "number") setRefreshes(body.entitlement.refreshesRemaining);
      } catch {
        next = "pending";
      }
      if (stopped) return;
      if (next === "confirmed") {
        setState("confirmed");
        router.refresh();
        return;
      }
      if (next === "failed" || next === "unverified") {
        setState(next);
        return;
      }
      // Webhooks and card confirmation can take a moment; keep checking for about two minutes.
      if (attempts >= 40) {
        setState("delayed");
        return;
      }
      setState("pending");
      timer = setTimeout(check, 3000);
    };
    void check();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [analysisId, paymentId, router]);

  const text: Record<State, string> = {
    checking: "Checking your payment with Dodo Payments…",
    pending: "Payment received by checkout. Waiting for Dodo Payments to confirm it; Founder Pass unlocks as soon as it does.",
    confirmed: `Founder Pass is active${refreshes === null ? "" : ` · ${refreshes} research ${refreshes === 1 ? "credit" : "credits"} available`}. Every result is now unlocked, with five workspaces.`,
    failed: "The payment didn't complete, so Founder Pass wasn't activated. You can try again from any upgrade button.",
    unverified: `We couldn't match this payment to your workspace, so nothing was unlocked. If you were charged, contact us with payment ID ${paymentId ?? "from your receipt"}.`,
    delayed: "Your payment hasn't been confirmed yet. It will unlock automatically once Dodo Payments confirms it; reload this page in a few minutes.",
  };
  const tone = state === "confirmed" ? "border-leaf bg-leaf-soft" : state === "failed" || state === "unverified" ? "border-coral/50 bg-white" : "border-sun bg-sun-soft";
  return <div role="status" aria-live="polite" className={`rounded-xl border p-4 text-sm ${tone}`}>{text[state]}</div>;
}
