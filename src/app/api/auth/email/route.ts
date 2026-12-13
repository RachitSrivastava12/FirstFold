import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { authClient } from "@/lib/server/auth";
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from "@/lib/server/http";
import { hashIp } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

/** Sends a six-digit sign-in code. The same response whether or not the address has an account. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = z.object({ email: z.email().max(254) }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("invalid_url", "Enter a valid email address.");
    const email = parsed.data.email.trim().toLowerCase();
    const store = getStore();
    const byIp = await store.consumeRateLimit(`auth:code:ip:${hashIp(clientIp(request))}`, 3600, 8);
    const byEmail = await store.consumeRateLimit(`auth:code:email:${hashIp(email)}`, 3600, 4);
    const blocked = !byIp.allowed ? byIp : !byEmail.allowed ? byEmail : null;
    if (blocked) throw new AppError("rate_limited", "Too many codes requested", { retryAfterSeconds: blocked.retryAfterSeconds });
    const client = await authClient();
    const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) {
      console.error("[auth] send code failed", error.status, error.code);
      throw new AppError(error.status === 429 ? "rate_limited" : "provider_busy", "Could not send a sign-in code");
    }
    return json({ sent: true });
  } catch (error) { return errorResponse(error); }
}
