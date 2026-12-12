import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/server/app-error";
import { FOUNDER_PASS_CENTS } from "@/lib/server/product-store";

export function stripeTestConfig() {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  const webhook = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret?.startsWith("sk_test_") || !webhook?.startsWith("whsec_")) throw new AppError("config_missing", "Stripe test key or webhook secret is not configured");
  return { secret, webhook };
}

export function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = header.split(",").map((part) => part.trim().split("="));
  const timestamp = Number(parts.find(([key]) => key === "t")?.[1]);
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now / 1000 - timestamp) > 300 || !signatures.length) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/.test(signature)) return false;
    return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
  });
}

export async function createCheckout(owner: string, analysisId: string, origin: string): Promise<string> {
  const { secret } = stripeTestConfig();
  const params = new URLSearchParams({
    mode: "payment",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(FOUNDER_PASS_CENTS),
    "line_items[0][price_data][product_data][name]": "FirstFold Founder Pass",
    "line_items[0][price_data][product_data][description]": "All qualified results, full available market intelligence, expanded tracker, CSV export, and five additional research credits",
    "line_items[0][quantity]": "1",
    success_url: `${origin}/analyse/${analysisId}/overview?checkout=success`,
    cancel_url: `${origin}/analyse/${analysisId}/opportunities?checkout=cancelled`,
    "metadata[owner_hash]": owner,
    "metadata[analysis_id]": analysisId,
    "payment_method_types[0]": "card",
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" }, body: params, cache: "no-store" });
  const result = await response.json() as { url?: string; error?: { message?: string } };
  if (!response.ok || !result.url?.startsWith("https://checkout.stripe.com/")) throw new AppError("extraction_failed", result.error?.message ?? "Stripe checkout could not start");
  return result.url;
}
