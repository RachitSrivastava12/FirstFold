import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Keeps the Supabase session fresh: when the access token is near expiry,
 * reading the claims refreshes it and the new cookies are written onto the
 * response. Server Components can't set cookies, so this is where it happens.
 * Authorisation never happens here; every route checks on its own.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  let response = NextResponse.next({ request });
  if (!url || !key) return response;
  // Only requests that carry a Supabase session need a refresh.
  if (!request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"))) return response;
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (items) => {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Pages and the app's own API routes; not static files, the payment webhook or the research worker.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|api/payments/webhook|api/research/worker|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml)$).*)"],
};
