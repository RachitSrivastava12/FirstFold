import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCheckout, verifyStripeSignature } from "@/lib/server/stripe";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Stripe test checkout", () => {
  it("requires test credentials and sends the server-controlled $19 price", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_example");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_example");
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = init.body as URLSearchParams;
      expect(body.get("line_items[0][price_data][unit_amount]")).toBe("1900");
      expect(body.get("line_items[0][quantity]")).toBe("1");
      expect(body.get("metadata[owner_hash]")).toBe("a".repeat(64));
      return Response.json({ url: "https://checkout.stripe.com/c/pay/test" });
    });
    vi.stubGlobal("fetch", fetch);
    expect(await createCheckout("a".repeat(64), "a70d7a99-cafd-46b7-9d10-8728cdcf5e1e", "https://firstfold.example")).toMatch(/^https:\/\/checkout\.stripe\.com/);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("accepts only a recent valid HMAC signature", () => {
    const payload = JSON.stringify({ type: "checkout.session.completed" });
    const now = Date.parse("2026-12-12T00:00:00Z");
    const timestamp = Math.floor(now / 1000);
    const signature = createHmac("sha256", "whsec_example").update(`${timestamp}.${payload}`).digest("hex");
    expect(verifyStripeSignature(payload, `t=${timestamp},v1=${signature}`, "whsec_example", now)).toBe(true);
    expect(verifyStripeSignature(payload + " ", `t=${timestamp},v1=${signature}`, "whsec_example", now)).toBe(false);
    expect(verifyStripeSignature(payload, `t=${timestamp - 301},v1=${signature}`, "whsec_example", now)).toBe(false);
    expect(verifyStripeSignature(payload, `t=${timestamp},v1=invalid`, "whsec_example", now)).toBe(false);
  });
});
