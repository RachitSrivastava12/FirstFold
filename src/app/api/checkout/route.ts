import { z } from "zod";
import { AppError, toAppError } from "@/lib/server/app-error";
import { assertSameOrigin, errorResponse, json, readJson, requireAccountOwner } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { createFounderCheckout } from "@/lib/server/payments";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    // Purchases belong to an account, so the pass follows the founder across devices.
    const owner = await requireAccountOwner();
    const parsed = z.object({ analysisId: z.uuid() }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("not_found");
    const { analysisId } = parsed.data;
    const store = getStore();
    if (!await store.getForOwner(analysisId, owner)) throw new AppError("not_found");
    const limit = await store.consumeRateLimit(`checkout:owner:${owner.slice(0, 32)}`, 3600, 5);
    if (!limit.allowed) throw new AppError("rate_limited", "Too many checkout attempts", { retryAfterSeconds: limit.retryAfterSeconds });
    const current = await entitlement(owner);
    if (current.founderPass && current.refreshesRemaining > 0) throw new AppError("forbidden", "Founder Pass is already active");
    const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (process.env.NODE_ENV === "production" && !site) throw new AppError("config_missing", "Set NEXT_PUBLIC_SITE_URL for checkout redirects");
    let origin: string;
    try { origin = site ? new URL(site).origin : new URL(request.url).origin; }
    catch { throw new AppError("config_missing", "NEXT_PUBLIC_SITE_URL must be a valid URL"); }
    if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) throw new AppError("config_missing", "Checkout redirects require HTTPS");
    return json({ url: await createFounderCheckout(owner, analysisId, origin) });
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "config_missing") {
      console.error("[checkout] not configured", appError.detail);
      return Response.json({ error: { code: "config_missing", title: "Checkout isn't available yet", message: "Payments aren't set up on this server yet, so nothing was charged. Your results are still here." } }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (appError.code === "extraction_failed") {
      console.error("[checkout] provider error", appError.detail);
      return Response.json({ error: { code: "provider_busy", title: "Checkout couldn't open", message: "The payment provider didn't respond, so nothing was charged. Try again in a moment." } }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    return errorResponse(error);
  }
}
