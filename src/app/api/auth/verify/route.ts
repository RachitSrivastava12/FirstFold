import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { authClient, finishSignIn, safeNext } from "@/lib/server/auth";
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from "@/lib/server/http";
import { hashIp } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

/** Checks the emailed code, starts the session, and claims this browser's anonymous work. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = z.object({ email: z.email().max(254), code: z.string().trim().regex(/^\d{6,10}$/), next: z.string().max(512).optional() }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("invalid_url", "Enter the code from your email.");
    const email = parsed.data.email.trim().toLowerCase();
    const store = getStore();
    const byIp = await store.consumeRateLimit(`auth:verify:ip:${hashIp(clientIp(request))}`, 3600, 20);
    const byEmail = await store.consumeRateLimit(`auth:verify:email:${hashIp(email)}`, 3600, 8);
    const blocked = !byIp.allowed ? byIp : !byEmail.allowed ? byEmail : null;
    if (blocked) throw new AppError("rate_limited", "Too many attempts", { retryAfterSeconds: blocked.retryAfterSeconds });
    const client = await authClient();
    const { data, error } = await client.auth.verifyOtp({ email, token: parsed.data.code, type: "email" });
    if (error || !data.user?.id || data.user.email?.toLowerCase() !== email) throw new AppError("forbidden", "That code is invalid or has expired");
    const { claim } = await finishSignIn({ id: data.user.id, email });
    return json({ signedIn: true, claimed: claim === "claimed", next: safeNext(parsed.data.next) });
  } catch (error) { return errorResponse(error); }
}
