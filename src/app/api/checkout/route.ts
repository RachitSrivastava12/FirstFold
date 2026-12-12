import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { createCheckout } from "@/lib/server/stripe";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const owner = await currentOwnerHash();
    const parsed = z.object({ analysisId: z.uuid() }).safeParse(await readJson(request));
    if (!owner || !parsed.success) throw new AppError("not_found");
    const { analysisId } = parsed.data;
    const store = getStore();
    if (!await store.getForOwner(analysisId, owner)) throw new AppError("not_found");
    const limit = await store.consumeRateLimit(`checkout:owner:${owner.slice(0, 32)}`, 3600, 5);
    if (!limit.allowed) throw new AppError("rate_limited", "Too many checkout attempts", { retryAfterSeconds: limit.retryAfterSeconds });
    const current = await entitlement(owner);
    if (current.founderPass && current.credits > 0) throw new AppError("forbidden", "Founder Pass is already active");
    const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (process.env.NODE_ENV === "production" && !site) throw new AppError("config_missing", "Set NEXT_PUBLIC_SITE_URL for checkout redirects");
    let origin: string;
    try { origin = site ? new URL(site).origin : new URL(request.url).origin; }
    catch { throw new AppError("config_missing", "NEXT_PUBLIC_SITE_URL must be a valid URL"); }
    if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) throw new AppError("config_missing", "Checkout redirects require HTTPS");
    return json({ url: await createCheckout(owner, analysisId, origin) });
  } catch (error) { return errorResponse(error); }
}
