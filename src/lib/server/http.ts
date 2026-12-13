import { cookies } from "next/headers";
import { ERROR_CATALOG } from "@/lib/analysis/errors";
import type { ApiErrorBody } from "@/lib/analysis/types";
import { AppError, toAppError } from "@/lib/server/app-error";
import { generateSessionToken, hashSessionToken, ownerHashFrom, SESSION_COOKIE, sessionCookieOptions } from "@/lib/server/session";
import { cache } from "react";
import { accountOwner, accountsEnabled, anonymousOwner } from "@/lib/server/auth";

/** Shared plumbing for the analysis route handlers. */

const NO_STORE = { "Cache-Control": "no-store" };

export function json<T>(body: T, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function errorResponse(error: unknown): Response {
  const appError = toAppError(error);
  if (appError.code === "internal" || appError.code === "storage_failed") {
    console.error("[api]", appError.code, appError.detail);
  }
  const info = ERROR_CATALOG[appError.code];
  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      title: info.title,
      // Validation errors carry their own precise, user-facing copy.
      message: (appError.code === "invalid_url" || appError.code === "upgrade_required") && appError.detail ? appError.detail : info.message,
      retryAfterSeconds: appError.retryAfterSeconds,
    },
  };
  const headers: Record<string, string> = { ...NO_STORE };
  if (appError.retryAfterSeconds) headers["Retry-After"] = String(appError.retryAfterSeconds);
  return Response.json(body, { status: info.httpStatus, headers });
}

/**
 * Cookie-authenticated POSTs must come from our own pages. SameSite=Lax already
 * stops cross-site form posts from carrying the cookie; this is the second lock.
 */
export function assertSameOrigin(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw new AppError("forbidden", `sec-fetch-site ${fetchSite}`);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    throw new AppError("forbidden", `origin ${origin}`);
  }
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * The caller's owner key: the signed-in account's, otherwise the anonymous
 * cookie's (only while it hasn't been claimed). Null when neither exists.
 * Use for reads that are open to anonymous visitors (the website review).
 */
export const currentOwnerHash = cache(async (): Promise<string | null> => {
  if (!accountsEnabled()) return ownerHashFrom((await cookies()).get(SESSION_COOKIE)?.value);
  return (await accountOwner()) ?? (await anonymousOwner());
});

/**
 * The signed-in account's owner key, for everything beyond the free website
 * review: research, market intelligence, the tracker and checkout.
 * Local development without Supabase has no accounts; the anonymous owner stands in.
 */
export async function requireAccountOwner(): Promise<string> {
  const owner = accountsEnabled() ? await accountOwner() : ownerHashFrom((await cookies()).get(SESSION_COOKIE)?.value);
  if (!owner) throw new AppError("auth_required");
  return owner;
}

/** True when the caller is signed in (always true locally without Supabase, where accounts don't exist). */
export async function isSignedIn(): Promise<boolean> {
  return accountsEnabled() ? (await accountOwner()) !== null : true;
}

/** The caller's owner key for starting a website review, issuing an anonymous cookie if needed. */
export async function ensureOwnerHash(): Promise<string> {
  const current = await currentOwnerHash();
  if (current) return current;
  const store = await cookies();
  const token = generateSessionToken();
  // Replaces a missing cookie, or one that was claimed by an account and grants nothing now.
  store.set(SESSION_COOKIE, token, sessionCookieOptions());
  return hashSessionToken(token);
}

export async function readJson(request: Request, maxBytes = 4096): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) throw new AppError("invalid_url", "Request body too large");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError("invalid_url", "Request body is not valid JSON");
  }
}
