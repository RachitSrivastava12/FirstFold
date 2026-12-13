import { NextResponse } from "next/server";
import { authClient, safeNext, siteOrigin } from "@/lib/server/auth";
import { hashIp } from "@/lib/server/session";
import { clientIp } from "@/lib/server/http";
import { getStore } from "@/lib/server/store";

/**
 * Starts Google sign-in. Supabase stores a PKCE verifier in this browser's
 * cookies, so the code that comes back can only be exchanged here: a sign-in
 * link forged by someone else fails at the callback.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  try {
    const limit = await getStore().consumeRateLimit(`auth:google:${hashIp(clientIp(request))}`, 600, 30);
    if (!limit.allowed) return NextResponse.redirect(new URL(`/signin?error=rate_limited&next=${encodeURIComponent(next)}`, request.url), 303);
    const origin = siteOrigin(request);
    const client = await authClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw error ?? new Error("no provider URL");
    return NextResponse.redirect(data.url, 303);
  } catch (error) {
    console.error("[auth] google start failed", error instanceof Error ? error.message : error);
    return NextResponse.redirect(new URL(`/signin?error=unavailable&next=${encodeURIComponent(next)}`, request.url), 303);
  }
}
