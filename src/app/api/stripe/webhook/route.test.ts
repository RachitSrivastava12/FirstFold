import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const { grantPurchase } = vi.hoisted(() => ({ grantPurchase: vi.fn(async () => true) }));
vi.mock("@/lib/server/product-store", () => ({ FOUNDER_PASS_CENTS: 1900, grantPurchase }));
import { POST } from "@/app/api/stripe/webhook/route";

afterEach(() => { vi.unstubAllEnvs(); grantPurchase.mockClear(); });

function request(amount: number, livemode: boolean) {
  const payload = JSON.stringify({ type: "checkout.session.completed", livemode, data: { object: { id: "cs_test_case", mode: "payment", payment_status: "paid", amount_total: amount, currency: "usd", payment_intent: "pi_test_case", metadata: { owner_hash: "a".repeat(64) } } } });
  const time = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "whsec_test_case").update(`${time}.${payload}`).digest("hex");
  return new Request("http://localhost:3000/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": `t=${time},v1=${signature}` }, body: payload });
}

describe("Stripe webhook entitlement gate", () => {
  it("grants only a signed paid test checkout for the server price", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_case");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_case");
    expect((await POST(request(1900, false))).status).toBe(200);
    expect(grantPurchase).toHaveBeenCalledWith("a".repeat(64), "cs_test_case", "pi_test_case", 1900, "usd");
    grantPurchase.mockClear();
    expect((await POST(request(900, false))).status).toBe(400);
    expect((await POST(request(1900, true))).status).toBe(400);
    expect(grantPurchase).not.toHaveBeenCalled();
  });
});
