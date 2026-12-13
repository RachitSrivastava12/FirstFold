import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { confirmFounderPayment } from "@/lib/server/payments";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";

/**
 * The founder came back from checkout, perhaps before the webhook. The
 * payment ID from the return URL is only a lookup key: the server fetches the
 * payment from Dodo and applies exactly the same checks as the webhook,
 * including that the checkout was created for this owner.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const owner = await currentOwnerHash();
    const parsed = z.object({ analysisId: z.uuid(), paymentId: z.string().regex(/^[A-Za-z0-9_-]{4,128}$/) }).safeParse(await readJson(request));
    if (!owner || !parsed.success) throw new AppError("not_found");
    const store = getStore();
    if (!await store.getForOwner(parsed.data.analysisId, owner)) throw new AppError("not_found");
    const limit = await store.consumeRateLimit(`payment-confirm:${owner.slice(0, 32)}`, 600, 40);
    if (!limit.allowed) throw new AppError("rate_limited", "Too many confirmation checks", { retryAfterSeconds: limit.retryAfterSeconds });
    const outcome = await confirmFounderPayment(parsed.data.paymentId, owner);
    const state = outcome.state === "granted" || outcome.state === "already_granted" ? "confirmed" : outcome.state === "rejected" ? "unverified" : outcome.state;
    if (outcome.state === "rejected") console.error("[payments:confirm] payment not granted", { reason: outcome.reason });
    return json({ state, entitlement: await entitlement(owner) });
  } catch (error) {
    return errorResponse(error);
  }
}
