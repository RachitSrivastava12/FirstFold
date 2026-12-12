import { FOUNDER_PASS_CENTS, grantPurchase } from "@/lib/server/product-store";
import { stripeTestConfig, verifyStripeSignature } from "@/lib/server/stripe";

export async function POST(request: Request) {
  let config: ReturnType<typeof stripeTestConfig>;
  try { config = stripeTestConfig(); } catch { return new Response("Stripe is not configured", { status: 503 }); }
  const payload = await request.text();
  if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), config.webhook)) return new Response("Invalid signature", { status: 400 });
  let event: { type?: string; livemode?: boolean; data?: { object?: Record<string, unknown> } };
  try { event = JSON.parse(payload); } catch { return new Response("Invalid payload", { status: 400 }); }
  if (event.livemode !== false) return new Response("Only test payments are accepted", { status: 400 });
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return Response.json({ received: true });
  const session = event.data?.object;
  const metadata = session?.metadata as Record<string, unknown> | undefined;
  const owner = metadata?.owner_hash;
  if (session?.payment_status !== "paid" || session.mode !== "payment" || typeof session.id !== "string" || typeof owner !== "string" || !/^[a-f0-9]{64}$/.test(owner) || session.amount_total !== FOUNDER_PASS_CENTS || session.currency !== "usd") return new Response("Invalid checkout session", { status: 400 });
  try {
    await grantPurchase(owner, session.id, typeof session.payment_intent === "string" ? session.payment_intent : "", session.amount_total, session.currency);
    return Response.json({ received: true });
  } catch { return new Response("Could not record purchase", { status: 500 }); }
}
