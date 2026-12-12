import { z } from "zod";
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from "@/lib/server/http";
import { hashIp } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";
import { sendAccountCode } from "@/lib/server/account";
import { AppError } from "@/lib/server/app-error";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = z.object({ email: z.email().max(254) }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("forbidden", "Enter a valid email");
    const limit = await getStore().consumeRateLimit(`account:code:${hashIp(clientIp(request))}`, 3600, 5);
    if (!limit.allowed) throw new AppError("rate_limited", "Too many codes requested", { retryAfterSeconds: limit.retryAfterSeconds });
    await sendAccountCode(parsed.data.email);
    return json({ sent: true });
  } catch (error) { return errorResponse(error); }
}
