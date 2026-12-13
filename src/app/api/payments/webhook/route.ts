import { toAppError } from "@/lib/server/app-error";
import { confirmFounderPayment, reconcileFounderReversal, verifyWebhook } from "@/lib/server/payments";

/**
 * Dodo Payments webhook (Standard Webhooks). Configure this URL in the Dodo
 * dashboard for payment.succeeded, payment.failed and payment.cancelled.
 *
 * The event only names a payment: the grant decision is made on the payment
 * as fetched from Dodo with our own key (see confirmFounderPayment), so a
 * replayed, reordered or duplicated delivery can never add credits twice.
 * Non-2xx answers make Dodo retry (up to 8 times over ~28 hours), so only
 * transient failures (Dodo or the database unavailable) return 500.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  let event: ReturnType<typeof verifyWebhook>;
  try {
    event = verifyWebhook(rawBody, request.headers);
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "config_missing") {
      console.error("[payments:webhook] not configured", appError.detail);
      return new Response("Payments are not configured", { status: 503 });
    }
    return new Response("Invalid signature", { status: 401 });
  }

  if (["refund.succeeded", "dispute.lost", "dispute.accepted"].includes(event.type)) {
    try {
      const state = await reconcileFounderReversal(event.type, event.data);
      if (state === "invalid") return new Response("Missing or invalid reversal identifier", { status: 400 });
      if (state === "unknown") return new Response("Payment grant not recorded yet", { status: 409 });
      return Response.json({ received: true, state });
    } catch (error) {
      console.error("[payments:webhook] reversal reconciliation failed", { code: toAppError(error).code });
      return new Response("Could not reconcile reversal", { status: 500 });
    }
  }
  if (event.type !== "payment.succeeded") {
    // Failed and cancelled payments grant nothing; the founder sees the state on return.
    return Response.json({ received: true });
  }
  const paymentId = typeof event.data.payment_id === "string" ? event.data.payment_id : "";
  if (!paymentId) return new Response("Missing payment_id", { status: 400 });
  try {
    const outcome = await confirmFounderPayment(paymentId);
    if (outcome.state === "rejected") console.error("[payments:webhook] payment not granted", { paymentId, reason: outcome.reason });
    // Pending: payment.succeeded arrived before the payment reads as succeeded. Retry later.
    if (outcome.state === "pending") return new Response("Payment not settled yet", { status: 409 });
    return Response.json({ received: true, state: outcome.state });
  } catch (error) {
    console.error("[payments:webhook] confirmation failed", { paymentId, error: toAppError(error).detail });
    return new Response("Could not confirm payment", { status: 500 });
  }
}
