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
    if (!await getStore().getForOwner(analysisId, owner)) throw new AppError("not_found");
    const current = await entitlement(owner);
    if (current.founderPass && current.credits > 0) throw new AppError("forbidden", "Founder Pass is already active");
    const origin = new URL(request.url).origin;
    return json({ url: await createCheckout(owner, analysisId, origin) });
  } catch (error) { return errorResponse(error); }
}
