import { NextResponse } from "next/server";
import { authClient, finishSignIn, safeNext, siteOrigin } from "@/lib/server/auth";

/**
 * Google returns here with a one-time code. Exchanging it needs the PKCE
 * verifier cookie set when this browser started sign-in, so a code from
 * another browser (or a forged link) cannot log anyone in. The redirect
 * target is a validated same-site path only.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  let origin: string;
  try { origin = siteOrigin(request); } catch { origin = url.origin; }
  const fail = (reason: string) => NextResponse.redirect(new URL(`/signin?error=${reason}&next=${encodeURIComponent(next)}`, origin), 303);
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code || code.length > 512) return fail(url.searchParams.get("error") === "access_denied" ? "cancelled" : "oauth");
  try {
    const client = await authClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.user?.id) return fail("oauth");
    const { claim } = await finishSignIn({ id: data.user.id, email: data.user.email ?? null });
    const target = new URL(next, origin);
    if (claim === "claimed") target.searchParams.set("claimed", "1");
    return NextResponse.redirect(target, 303);
  } catch (error) {
    console.error("[auth] callback failed", error instanceof Error ? error.message : error);
    return fail("unavailable");
  }
}
