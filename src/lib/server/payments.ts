import DodoPayments from "dodopayments";
import { AppError } from "@/lib/server/app-error";
import {
  FOUNDER_PASS_CENTS,
  findCheckout,
  grantFounderPayment,
  recordCheckout,
  revokeFounderPayment,
  type PaymentMode,
} from "@/lib/server/product-store";

/**
 * Founder Pass payments through Dodo Payments hosted checkout.
 *
 * Trust model: the browser never decides anything. The server creates the
 * checkout for a fixed product and binds its session to the owner before
 * redirecting. A signed webhook (or the founder's return) only tells us WHICH
 * payment to look at; the payment itself is then fetched from Dodo with our
 * own key and must be succeeded, for our product, at $19.00 USD before tax,
 * from a checkout this server created for that owner in the same mode.
 */

export type PaymentsConfig = {
  apiKey: string;
  webhookKey: string | null;
  productId: string;
  environment: "test_mode" | "live_mode";
  mode: PaymentMode;
};

/** Reads the Dodo configuration. Live mode must be chosen explicitly; test mode is the default. */
export function paymentsConfig(env: NodeJS.ProcessEnv = process.env): PaymentsConfig {
  const apiKey = env.DODO_PAYMENTS_API_KEY?.trim();
  const productId = env.DODO_PAYMENTS_PRODUCT_ID?.trim();
  const webhookKey = env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || null;
  const raw = env.DODO_PAYMENTS_ENVIRONMENT?.trim() || "test_mode";
  if (raw !== "test_mode" && raw !== "live_mode") throw new AppError("config_missing", "DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode");
  if (!apiKey || !productId) throw new AppError("config_missing", "Dodo Payments API key or Founder Pass product ID is not configured");
  // A key from the other mode is a configuration mistake, never something to try.
  if ((raw === "test_mode" && apiKey.startsWith("dodo_live_")) || (raw === "live_mode" && apiKey.startsWith("dodo_test_"))) {
    throw new AppError("config_missing", "The Dodo Payments API key does not match DODO_PAYMENTS_ENVIRONMENT");
  }
  return { apiKey, webhookKey, productId, environment: raw, mode: raw === "live_mode" ? "live" : "test" };
}

type Client = Pick<DodoPayments, "checkoutSessions" | "payments" | "products" | "webhooks"> & Partial<Pick<DodoPayments, "refunds" | "disputes">>;
let factory: (config: PaymentsConfig) => Client = (config) =>
  new DodoPayments({ bearerToken: config.apiKey, environment: config.environment, webhookKey: config.webhookKey, maxRetries: 2, timeout: 20_000 });

/** Tests only: replaces the SDK client. */
export function setPaymentsClientFactory(next: (config: PaymentsConfig) => Client) {
  factory = next;
}

/** Creates a hosted checkout for the Founder Pass and binds it to the owner. Returns the checkout URL. */
export async function createFounderCheckout(owner: string, analysisId: string, origin: string): Promise<string> {
  const config = paymentsConfig();
  const client = factory(config);
  let session: { session_id: string; checkout_url?: string | null };
  try {
    session = await client.checkoutSessions.create({
      product_cart: [{ product_id: config.productId, quantity: 1 }],
      return_url: `${origin}/analyse/${analysisId}/overview?checkout=return`,
      cancel_url: `${origin}/analyse/${analysisId}/opportunities?checkout=cancelled`,
      // Informational only: ownership comes from the checkout record below.
      metadata: { owner_hash: owner, analysis_id: analysisId, product: "founder_pass" },
      billing_currency: "USD",
      feature_flags: { allow_currency_selection: false, allow_discount_code: false },
    });
  } catch (error) {
    throw new AppError("extraction_failed", `Dodo checkout could not start: ${error instanceof Error ? error.message : String(error)}`);
  }
  const url = session.checkout_url ?? "";
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (!session.session_id || !url.startsWith("https://") || !(host === "dodopayments.com" || host.endsWith(".dodopayments.com"))) {
    throw new AppError("extraction_failed", "Dodo returned an unexpected checkout URL");
  }
  await recordCheckout({ checkoutSessionId: session.session_id, mode: config.mode, owner, analysisId, productId: config.productId });
  return url;
}

export type ConfirmOutcome =
  | { state: "granted" | "already_granted"; owner: string; analysisId: string }
  | { state: "pending"; status: string }
  | { state: "failed"; status: string }
  | { state: "rejected"; reason: string };

const FAILED = new Set(["failed", "cancelled"]);

/**
 * Verifies one payment with Dodo and grants the Founder Pass if, and only if,
 * it is a succeeded $19 USD payment for our product from a checkout this
 * server created. Safe to call any number of times: grants happen once.
 * `expectedOwner`: when the founder returns from checkout, the payment must be theirs.
 */
export async function confirmFounderPayment(paymentId: string, expectedOwner?: string): Promise<ConfirmOutcome> {
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(paymentId)) return { state: "rejected", reason: "malformed payment id" };
  const config = paymentsConfig();
  const payment = await factory(config).payments.retrieve(paymentId);
  if (payment.status && FAILED.has(payment.status)) return { state: "failed", status: payment.status };
  // processing, requires_* and anything new: not settled yet, so nothing is granted.
  if (payment.status !== "succeeded") return { state: "pending", status: payment.status ?? "unknown" };

  const sessionId = payment.checkout_session_id ?? "";
  const checkout = sessionId ? await findCheckout(sessionId) : null;
  if (!checkout) return { state: "rejected", reason: "payment is not from a checkout this server created" };
  if (checkout.mode !== config.mode) return { state: "rejected", reason: "payment mode does not match this deployment" };
  if (expectedOwner && checkout.owner !== expectedOwner) return { state: "rejected", reason: "payment belongs to another owner" };
  const metadataOwner = payment.metadata?.owner_hash;
  if (metadataOwner !== undefined && metadataOwner !== checkout.owner) return { state: "rejected", reason: "payment metadata names another owner" };

  const cart = payment.product_cart ?? [];
  if (cart.length !== 1 || cart[0].product_id !== config.productId || cart[0].product_id !== checkout.productId || cart[0].quantity !== 1) {
    return { state: "rejected", reason: "payment is not exactly one Founder Pass" };
  }
  // The price is checked as Dodo is configured to charge it: a fixed one-time
  // $19.00 USD price, where tax is either inside the total (tax-inclusive) or on top.
  const price = await founderPrice(config);
  if (!price) return { state: "rejected", reason: "Founder Pass product is not a fixed one-time 1900 USD price" };
  const tax = payment.tax ?? 0;
  if (!Number.isInteger(tax) || tax < 0 || !Number.isInteger(payment.total_amount)) return { state: "rejected", reason: "malformed amount" };
  const priceCharged = price.taxInclusive ? payment.total_amount : payment.total_amount - tax;
  if (payment.currency !== "USD" || priceCharged !== FOUNDER_PASS_CENTS) {
    return { state: "rejected", reason: `unexpected amount ${payment.total_amount} ${payment.currency} (tax ${tax}, ${price.taxInclusive ? "inclusive" : "exclusive"})` };
  }

  const result = await grantFounderPayment({
    paymentId: payment.payment_id,
    mode: config.mode,
    checkoutSessionId: sessionId,
    owner: checkout.owner,
    productId: cart[0].product_id,
    amountCents: priceCharged,
    taxCents: tax,
    currency: payment.currency,
  });
  if (result === "invalid") return { state: "rejected", reason: "database rejected the grant" };
  return { state: result === "granted" ? "granted" : "already_granted", owner: checkout.owner, analysisId: checkout.analysisId };
}

/** A signed event only identifies a reversal; retrieve its current state from Dodo. */
export async function reconcileFounderReversal(type: string, data: { refund_id?: string; dispute_id?: string }): Promise<"revoked" | "duplicate" | "unknown" | "invalid" | "ignored"> {
  const config = paymentsConfig();
  const client = factory(config);
  if (type === "refund.succeeded") {
    if (!data.refund_id || !client.refunds) return "invalid";
    const refund = await client.refunds.retrieve(data.refund_id);
    if (refund.status !== "succeeded" || refund.is_partial) return "ignored";
    if (!refund.payment_id || !/^[A-Za-z0-9_-]{4,128}$/.test(refund.payment_id)) return "invalid";
    return revokeFounderPayment(refund.payment_id, config.mode);
  }
  if (type === "dispute.lost" || type === "dispute.accepted") {
    if (!data.dispute_id || !client.disputes) return "invalid";
    const dispute = await client.disputes.retrieve(data.dispute_id);
    if (dispute.dispute_status !== "dispute_lost" && dispute.dispute_status !== "dispute_accepted") return "ignored";
    if (!dispute.payment_id || !/^[A-Za-z0-9_-]{4,128}$/.test(dispute.payment_id)) return "invalid";
    return revokeFounderPayment(dispute.payment_id, config.mode);
  }
  return "ignored";
}

/** The Founder Pass price as configured in Dodo, if it is exactly what we sell. */
async function founderPrice(config: PaymentsConfig): Promise<{ taxInclusive: boolean } | null> {
  const product = await factory(config).products.retrieve(config.productId);
  const price = product.price as { type?: string; price?: number; currency?: string; tax_inclusive?: boolean | null; pay_what_you_want?: boolean; purchasing_power_parity?: boolean; discount?: number };
  if (product.is_recurring || price.type !== "one_time_price" || price.price !== FOUNDER_PASS_CENTS || price.currency !== "USD") return null;
  if (price.pay_what_you_want || price.purchasing_power_parity || (price.discount ?? 0) !== 0) return null;
  return { taxInclusive: price.tax_inclusive === true };
}

const WEBHOOK_HEADERS = ["webhook-id", "webhook-signature", "webhook-timestamp"] as const;

/**
 * Verifies a webhook with the SDK's Standard Webhooks check and returns the event.
 * Throws if any signature header is missing (the SDK skips verification without
 * headers, so this never lets that happen) or if the signature is invalid or stale.
 */
export function verifyWebhook(rawBody: string, headers: Headers): { type: string; data: { payment_id?: string; refund_id?: string; dispute_id?: string; status?: string | null } } {
  const config = paymentsConfig();
  if (!config.webhookKey) throw new AppError("config_missing", "DODO_PAYMENTS_WEBHOOK_KEY is not configured");
  const signed: Record<string, string> = {};
  for (const name of WEBHOOK_HEADERS) {
    const value = headers.get(name);
    if (!value) throw new AppError("forbidden", `Missing ${name} header`);
    signed[name] = value;
  }
  const event = factory(config).webhooks.unwrap(rawBody, { headers: signed, key: config.webhookKey }) as unknown as { type?: unknown; data?: unknown };
  if (typeof event?.type !== "string" || !event.data || typeof event.data !== "object") throw new AppError("forbidden", "Malformed webhook event");
  return event as { type: string; data: { payment_id?: string; refund_id?: string; dispute_id?: string; status?: string | null } };
}
