import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Anonymous ownership. A founder doesn't register to start an analysis;
 * instead their browser holds a 256-bit random token in an HttpOnly cookie.
 * Only its SHA-256 hash is stored, next to each analysis they start, and every
 * read requires the hash to match. Knowing (or guessing) an analysis ID is not
 * enough to see it, and a database leak doesn't reveal usable tokens.
 */

export const SESSION_COOKIE = "ff_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isValidSessionToken(token: string | undefined | null): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function ownerHashFrom(token: string | undefined | null): string | null {
  return isValidSessionToken(token) ? hashSessionToken(token) : null;
}

/** Constant-time comparison of two hex hashes. */
export function sameOwner(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/** Hashes a client IP for rate limiting so raw IPs are never stored. */
export function hashIp(ip: string): string {
  return createHash("sha256").update(`ip:${ip}`).digest("hex").slice(0, 32);
}
