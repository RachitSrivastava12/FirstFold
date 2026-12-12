import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin } from "@/lib/server/http";
import {
  generateSessionToken,
  hashSessionToken,
  isValidSessionToken,
  ownerHashFrom,
  sameOwner,
  sessionCookieOptions,
} from "@/lib/server/session";

describe("anonymous session credential", () => {
  it("generates 256-bit, URL-safe, unique tokens", () => {
    const tokens = new Set(Array.from({ length: 200 }, generateSessionToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
      expect(isValidSessionToken(token)).toBe(true);
    }
  });

  it("stores only a SHA-256 hash, never the token", () => {
    const token = generateSessionToken();
    const hash = hashSessionToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(hashSessionToken(token)).toBe(hash);
  });

  it("ignores missing or malformed cookies", () => {
    expect(ownerHashFrom(undefined)).toBeNull();
    expect(ownerHashFrom("")).toBeNull();
    expect(ownerHashFrom("short")).toBeNull();
    expect(ownerHashFrom(`${generateSessionToken()}x`)).toBeNull();
  });

  it("compares owners in constant time and only on exact match", () => {
    const a = hashSessionToken(generateSessionToken());
    const b = hashSessionToken(generateSessionToken());
    expect(sameOwner(a, a)).toBe(true);
    expect(sameOwner(a, b)).toBe(false);
    expect(sameOwner(a, "")).toBe(false);
  });

  it("uses an HttpOnly, SameSite=Lax cookie", () => {
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });
});

describe("assertSameOrigin", () => {
  const post = (headers: Record<string, string>) =>
    new Request("https://firstfold.app/api/analyses", { method: "POST", headers });

  it("allows same-origin requests", () => {
    expect(() => assertSameOrigin(post({ origin: "https://firstfold.app", "sec-fetch-site": "same-origin" }))).not.toThrow();
  });

  it("rejects cross-site requests", () => {
    expect(() => assertSameOrigin(post({ origin: "https://evil.example.org" }))).toThrow(AppError);
    expect(() => assertSameOrigin(post({ "sec-fetch-site": "cross-site" }))).toThrow(AppError);
  });
});
