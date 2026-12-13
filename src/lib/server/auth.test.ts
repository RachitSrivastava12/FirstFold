import { afterEach, describe, expect, it, vi } from "vitest";
import { safeNext, siteOrigin } from "@/lib/server/auth";

afterEach(() => vi.unstubAllEnvs());

describe("safeNext: only same-site paths survive sign-in", () => {
  it("keeps ordinary in-app paths with their query", () => {
    expect(safeNext("/analyse/123/opportunities")).toBe("/analyse/123/opportunities");
    expect(safeNext("/workspaces?claimed=1")).toBe("/workspaces?claimed=1");
  });

  it.each([
    ["absent", null],
    ["absolute URL", "https://evil.example/"],
    ["protocol-relative", "//evil.example/x"],
    ["backslash trick", "/\\evil.example"],
    ["javascript scheme", "javascript:alert(1)"],
    ["header injection", "/ok\r\nSet-Cookie: x=1"],
    ["tab", "/ok\tx"],
    ["API route", "/api/auth/delete"],
    ["auth route loop", "/auth/google?next=/"],
    ["oversized", `/${"a".repeat(600)}`],
    ["relative", "workspaces"],
  ])("falls back for %s", (_name, value) => {
    expect(safeNext(value)).toBe("/workspaces");
  });

  it("normalises dot segments without escaping the site", () => {
    expect(safeNext("/a/../workspaces")).toBe("/workspaces");
  });
});

describe("siteOrigin", () => {
  it("uses the configured site in production, never the request host", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://firstfold-zeta.vercel.app");
    expect(siteOrigin(new Request("https://attacker.example/auth/google"))).toBe("https://firstfold-zeta.vercel.app");
  });

  it("refuses to guess in production without a configured site", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(() => siteOrigin(new Request("https://attacker.example/"))).toThrow();
  });
});
