import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { verifyAccountCode } from "@/lib/server/account";
import { hashIp } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = z.object({ email: z.email().max(254), code: z.string().trim().min(6).max(12) }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("forbidden", "Enter your email and code");
    const limit = await getStore().consumeRateLimit(`account:verify:${hashIp(request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown")}`, 3600, 10);
    if (!limit.allowed) throw new AppError("rate_limited", "Too many attempts", { retryAfterSeconds: limit.retryAfterSeconds });
    await verifyAccountCode(parsed.data.email, parsed.data.code, await currentOwnerHash());
    return json({ verified: true });
  } catch (error) { return errorResponse(error); }
}
