import { createHmac } from "node:crypto";
import DodoPayments from "dodopayments";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmFounderPayment, createFounderCheckout, paymentsConfig, setPaymentsClientFactory, verifyWebhook, type PaymentsConfig } from "@/lib/server/payments";
import { assignMemoryWorkspace, claimResearch, entitlement, resetMemoryProductStore } from "@/lib/server/product-store";
import { POST as webhookPOST } from "@/app/api/payments/webhook/route";

const OWNER = "a".repeat(64);
const OTHER = "b".repeat(64);
const ANALYSIS = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "pdt_founder_pass";
// Standard Webhooks secrets are base64 after the whsec_ prefix.
const WEBHOOK_KEY = `whsec_${Buffer.from("firstfold-test-webhook-secret-32b").toString("base64")}`;

type FakePayment = Record<string, unknown>;
let payments: Map<string, FakePayment>;
let refunds: Map<string, FakePayment>;
let disputes: Map<string, FakePayment>;
let sessions: Array<Record<string, unknown>>;
let sessionCounter = 0;
// Mirrors the real test-mode product (read from Dodo on 2026-12-13): one-time 1900 USD, tax-inclusive.
let productPrice: Record<string, unknown>;
const REAL_PRICE = { type: "one_time_price", price: 1900, currency: "USD", tax_inclusive: true, discount: 0, pay_what_you_want: false, purchasing_power_parity: false };

function payment(overrides: FakePayment = {}): FakePayment {
  return { payment_id: "pay_1", status: "succeeded", checkout_session_id: "cks_1", product_cart: [{ product_id: PRODUCT, quantity: 1 }], total_amount: 1900, tax: 0, currency: "USD", metadata: { owner_hash: OWNER }, ...overrides };
}

function installFakeDodo() {
  setPaymentsClientFactory((config: PaymentsConfig) => {
    // The real SDK verifies webhooks; only the API calls are faked.
    const real = new DodoPayments({ bearerToken: config.apiKey, environment: config.environment, webhookKey: config.webhookKey });
    return {
      webhooks: real.webhooks,
      checkoutSessions: {
        create: vi.fn(async (body: Record<string, unknown>) => {
          sessions.push(body);
          sessionCounter += 1;
          return { session_id: `cks_${sessionCounter}`, checkout_url: `https://test.checkout.dodopayments.com/session/cks_${sessionCounter}` };
        }),
      },
      products: {
        retrieve: vi.fn(async () => ({ is_recurring: false, price: productPrice })),
      },
      payments: {
        retrieve: vi.fn(async (id: string) => {
          const found = payments.get(id);
          if (!found) throw new Error("404 payment not found");
          return found;
        }),
      },
      refunds: { retrieve: vi.fn(async (id: string) => refunds.get(id)) },
      disputes: { retrieve: vi.fn(async (id: string) => disputes.get(id)) },
    } as never;
  });
}

function signed(body: string, { id = "msg_1", secret = WEBHOOK_KEY, at = Math.floor(Date.now() / 1000) } = {}) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${at}.${body}`).digest("base64");
  return new Headers({ "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": `v1,${signature}` });
}

function webhookRequest(event: unknown, options?: Parameters<typeof signed>[1]) {
  const body = JSON.stringify(event);
  return new Request("http://localhost/api/payments/webhook", { method: "POST", headers: signed(body, options), body });
}

const succeeded = (paymentId = "pay_1") => ({ business_id: "bus_1", type: "payment.succeeded", timestamp: new Date().toISOString(), data: { payload_type: "Payment", payment_id: paymentId } });

beforeEach(() => {
  vi.stubEnv("DODO_PAYMENTS_API_KEY", "dodo_test_key");
  vi.stubEnv("DODO_PAYMENTS_WEBHOOK_KEY", WEBHOOK_KEY);
  vi.stubEnv("DODO_PAYMENTS_PRODUCT_ID", PRODUCT);
  vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "test_mode");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SECRET_KEY", "");
  payments = new Map();
  refunds = new Map();
  disputes = new Map();
  sessions = [];
  productPrice = { ...REAL_PRICE };
  resetMemoryProductStore();
  installFakeDodo();
});
afterEach(() => vi.unstubAllEnvs());

async function checkout(owner = OWNER) {
  const url = await createFounderCheckout(owner, ANALYSIS, "https://firstfold.example");
  return { url, sessionId: `cks_${sessionCounter}` };
}

describe("configuration", () => {
  it("defaults to test mode and refuses a key from the other mode", () => {
    expect(paymentsConfig().mode).toBe("test");
    vi.stubEnv("DODO_PAYMENTS_API_KEY", "dodo_live_key");
    expect(() => paymentsConfig()).toThrow(/does not match/);
    vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "production");
    expect(() => paymentsConfig()).toThrow(/test_mode or live_mode/);
    vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "test_mode");
    vi.stubEnv("DODO_PAYMENTS_PRODUCT_ID", "");
    expect(() => paymentsConfig()).toThrow(/not configured/);
  });
});

describe("checkout", () => {
  it("creates a server-controlled checkout for one Founder Pass and binds it to the owner", async () => {
    const { url } = await checkout();
    expect(url).toMatch(/^https:\/\/test\.checkout\.dodopayments\.com\//);
    expect(sessions[0]).toMatchObject({
      product_cart: [{ product_id: PRODUCT, quantity: 1 }],
      return_url: `https://firstfold.example/analyse/${ANALYSIS}/overview?checkout=return`,
      cancel_url: `https://firstfold.example/analyse/${ANALYSIS}/opportunities?checkout=cancelled`,
      billing_currency: "USD",
      feature_flags: { allow_currency_selection: false, allow_discount_code: false },
      metadata: { owner_hash: OWNER, analysis_id: ANALYSIS },
    });
  });
});

describe("granting", () => {
  it("revokes a full refund once, ignores partial refunds, and cannot re-grant on a late success", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    await confirmFounderPayment("pay_1");
    refunds.set("rf_1", { refund_id: "rf_1", payment_id: "pay_1", status: "succeeded", is_partial: true });
    const event = { business_id: "bus_1", type: "refund.succeeded", timestamp: new Date().toISOString(), data: { refund_id: "rf_1" } };
    expect((await webhookPOST(webhookRequest(event))).status).toBe(200);
    expect((await entitlement(OWNER)).founderPass).toBe(true);
    refunds.set("rf_1", { ...refunds.get("rf_1"), is_partial: false });
    expect((await webhookPOST(webhookRequest(event))).status).toBe(200);
    expect(await entitlement(OWNER)).toMatchObject({ founderPass: false, refreshesRemaining: 0 });
    expect((await webhookPOST(webhookRequest(event))).status).toBe(200);
    expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "already_granted" });
    expect((await entitlement(OWNER)).founderPass).toBe(false);
  });

  it("revokes an accepted dispute after checking its current Dodo status", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    await confirmFounderPayment("pay_1");
    disputes.set("dp_1", { dispute_id: "dp_1", payment_id: "pay_1", dispute_status: "dispute_opened" });
    const event = { business_id: "bus_1", type: "dispute.accepted", timestamp: new Date().toISOString(), data: { dispute_id: "dp_1" } };
    expect((await webhookPOST(webhookRequest(event))).status).toBe(200);
    expect((await entitlement(OWNER)).founderPass).toBe(true);
    disputes.set("dp_1", { ...disputes.get("dp_1"), dispute_status: "dispute_accepted" });
    expect((await webhookPOST(webhookRequest(event))).status).toBe(200);
    expect((await entitlement(OWNER)).founderPass).toBe(false);
  });
  it("grants the pass and ten refreshes exactly once, across duplicate webhooks and the founder's return", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    expect((await webhookPOST(webhookRequest(succeeded()))).status).toBe(200);
    expect(await entitlement(OWNER)).toMatchObject({ founderPass: true, refreshesRemaining: 10 });
    // Retried delivery, a new delivery ID and the return page all see the same payment.
    expect((await webhookPOST(webhookRequest(succeeded()))).status).toBe(200);
    expect((await webhookPOST(webhookRequest(succeeded(), { id: "msg_2" }))).status).toBe(200);
    expect(await confirmFounderPayment("pay_1", OWNER)).toMatchObject({ state: "already_granted" });
    expect(await entitlement(OWNER)).toMatchObject({ founderPass: true, refreshesRemaining: 10 });
  });

  it("confirms on return before the webhook arrives, and the late webhook adds nothing", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    expect(await confirmFounderPayment("pay_1", OWNER)).toMatchObject({ state: "granted" });
    await webhookPOST(webhookRequest(succeeded()));
    expect((await entitlement(OWNER)).refreshesRemaining).toBe(10);
  });

  it("checks the $19 price as Dodo charges it: tax inside the total for a tax-inclusive price", async () => {
    const { sessionId } = await checkout();
    // Tax-inclusive (the real product): the customer pays 1900 in total, tax is part of it.
    payments.set("pay_1", payment({ checkout_session_id: sessionId, total_amount: 1900, tax: 290 }));
    expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "granted" });
  });

  it("rejects tax added on top of a tax-inclusive price, and accepts it for a tax-exclusive one", async () => {
    const first = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: first.sessionId, total_amount: 2242, tax: 342 }));
    expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "rejected", reason: expect.stringMatching(/unexpected amount/) });
    productPrice = { ...REAL_PRICE, tax_inclusive: false };
    expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "granted" });
  });

  it("refuses to grant when the Dodo product is not a fixed one-time $19 USD price", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    for (const change of [{ price: 500 }, { currency: "INR" }, { type: "recurring_price" }, { pay_what_you_want: true }, { purchasing_power_parity: true }, { discount: 20 }]) {
      productPrice = { ...REAL_PRICE, ...change };
      expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "rejected", reason: expect.stringMatching(/not a fixed one-time/) });
    }
    expect((await entitlement(OWNER)).founderPass).toBe(false);
  });

  it("rejects malformed amounts", async () => {
    const { sessionId } = await checkout();
    for (const change of [{ tax: -10 }, { tax: 1.5 }, { total_amount: 1900.5 }]) {
      payments.set("pay_1", payment({ checkout_session_id: sessionId, ...change }));
      expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "rejected" });
    }
  });

  it("waits on processing payments and never grants failed or cancelled ones", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_p", payment({ payment_id: "pay_p", checkout_session_id: sessionId, status: "processing" }));
    payments.set("pay_f", payment({ payment_id: "pay_f", checkout_session_id: sessionId, status: "failed" }));
    payments.set("pay_c", payment({ payment_id: "pay_c", checkout_session_id: sessionId, status: "cancelled" }));
    expect(await confirmFounderPayment("pay_p", OWNER)).toMatchObject({ state: "pending" });
    expect((await webhookPOST(webhookRequest(succeeded("pay_p")))).status).toBe(409);
    expect(await confirmFounderPayment("pay_f", OWNER)).toMatchObject({ state: "failed" });
    expect(await confirmFounderPayment("pay_c", OWNER)).toMatchObject({ state: "failed" });
    const failedEvent = { ...succeeded("pay_f"), type: "payment.failed" };
    expect((await webhookPOST(webhookRequest(failedEvent))).status).toBe(200);
    expect((await entitlement(OWNER)).founderPass).toBe(false);
  });

  it("rejects wrong amount, currency, product, quantity, unknown checkouts and another owner's payment", async () => {
    const { sessionId } = await checkout();
    const cases: Array<[FakePayment, RegExp]> = [
      [{ total_amount: 900 }, /amount/],
      [{ currency: "INR" }, /amount/],
      [{ product_cart: [{ product_id: "pdt_other", quantity: 1 }] }, /exactly one Founder Pass/],
      [{ product_cart: [{ product_id: PRODUCT, quantity: 2 }] }, /exactly one Founder Pass/],
      [{ product_cart: [{ product_id: PRODUCT, quantity: 1 }, { product_id: "pdt_other", quantity: 1 }] }, /exactly one Founder Pass/],
      [{ checkout_session_id: "cks_not_ours" }, /not from a checkout/],
      [{ checkout_session_id: null }, /not from a checkout/],
      [{ metadata: { owner_hash: OTHER } }, /another owner/],
    ];
    for (const [overrides, reason] of cases) {
      payments.set("pay_x", payment({ payment_id: "pay_x", checkout_session_id: sessionId, ...overrides }));
      const outcome = await confirmFounderPayment("pay_x");
      expect(outcome.state).toBe("rejected");
      if (outcome.state === "rejected") expect(outcome.reason).toMatch(reason);
    }
    // The founder's return can only confirm their own checkout.
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    expect(await confirmFounderPayment("pay_1", OTHER)).toMatchObject({ state: "rejected" });
    expect((await entitlement(OWNER)).founderPass).toBe(false);
  });

  it("never grants a test-mode checkout to a live deployment", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "live_mode");
    vi.stubEnv("DODO_PAYMENTS_API_KEY", "dodo_live_key");
    expect(await confirmFounderPayment("pay_1")).toMatchObject({ state: "rejected", reason: expect.stringMatching(/mode/) });
  });

  it("unlocks an included run in each new workspace, without spending refreshes", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    await confirmFounderPayment("pay_1");
    assignMemoryWorkspace(OWNER, "one.example", "one.example", "22222222-2222-4222-8222-222222222222");
    assignMemoryWorkspace(OWNER, "two.example", "two.example", "33333333-3333-4333-8333-333333333333");
    expect(await claimResearch("22222222-2222-4222-8222-222222222222", OWNER, false)).toBe("included");
    expect(await claimResearch("33333333-3333-4333-8333-333333333333", OWNER, false)).toBe("included");
    expect((await entitlement(OWNER)).refreshesRemaining).toBe(10);
  });
});

describe("webhook signatures", () => {
  it("rejects missing, forged, foreign-key and stale signatures before reading the payment", async () => {
    const { sessionId } = await checkout();
    payments.set("pay_1", payment({ checkout_session_id: sessionId }));
    const body = JSON.stringify(succeeded());
    const bare = new Request("http://localhost/api/payments/webhook", { method: "POST", body });
    expect((await webhookPOST(bare)).status).toBe(401);
    const otherKey = `whsec_${Buffer.from("someone-else-entirely-0123456789").toString("base64")}`;
    expect((await webhookPOST(webhookRequest(succeeded(), { secret: otherKey }))).status).toBe(401);
    expect((await webhookPOST(webhookRequest(succeeded(), { at: Math.floor(Date.now() / 1000) - 3600 }))).status).toBe(401);
    // Body changed after signing.
    const headers = signed(body);
    const tampered = new Request("http://localhost/api/payments/webhook", { method: "POST", headers, body: body.replace("pay_1", "pay_2") });
    expect((await webhookPOST(tampered)).status).toBe(401);
    expect((await entitlement(OWNER)).founderPass).toBe(false);
    expect(() => verifyWebhook(body, new Headers())).toThrow(/Missing webhook-id/);
  });

  it("answers 503 when the webhook key is not configured", async () => {
    vi.stubEnv("DODO_PAYMENTS_WEBHOOK_KEY", "");
    expect((await webhookPOST(webhookRequest(succeeded()))).status).toBe(503);
  });
});
