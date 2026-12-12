import { describe, expect, it } from "vitest";
import { parseWebsiteUrl } from "@/lib/validation";

function ok(input: string) {
  const result = parseWebsiteUrl(input);
  if (!result.success) throw new Error(`expected ${input} to be valid: ${result.error}`);
  return result.data;
}

function error(input: string) {
  const result = parseWebsiteUrl(input);
  if (result.success) throw new Error(`expected ${input} to be rejected`);
  return result.error;
}

describe("parseWebsiteUrl: normalisation", () => {
  it.each([
    ["example.com", "https://example.com/", "example.com"],
    ["www.example.com", "https://www.example.com/", "example.com"],
    ["https://example.com", "https://example.com/", "example.com"],
    ["http://example.com", "http://example.com/", "example.com"],
    ["  Example.COM  ", "https://example.com/", "example.com"],
    ["example.com/pricing#plans", "https://example.com/pricing", "example.com"],
    ["example.com.", "https://example.com/", "example.com"],
    ["shop.example.co.uk", "https://shop.example.co.uk/", "shop.example.co.uk"],
  ])("%s → %s", (input, url, hostname) => {
    expect(ok(input)).toEqual({ url, hostname });
  });

  it("accepts internationalised domains as punycode", () => {
    expect(ok("bücher.de").url).toBe("https://xn--bcher-kva.de/");
  });
});

describe("parseWebsiteUrl: rejections", () => {
  it.each(["", "   "])("rejects empty input %j", (input) => {
    expect(error(input)).toMatch(/enter your website/i);
  });

  it.each([
    "localhost",
    "http://localhost:3000",
    "127.0.0.1",
    "http://10.0.0.1",
    "http://192.168.1.1/admin",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data",
    "http://0x7f.0.0.1",
    "http://2130706433",
    "printer.local",
    "service.internal",
    "app.localhost",
    "router.lan",
    "nas.home.arpa",
    "site.test",
    "tidyshift.example",
  ])("rejects private or local address %s", (input) => {
    expect(error(input)).toMatch(/public website|doesn't look like a website/i);
  });

  it.each(["ftp://example.com", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi"])(
    "rejects non-http scheme %s",
    (input) => {
      expect(parseWebsiteUrl(input).success).toBe(false);
    },
  );

  it("rejects embedded credentials", () => {
    expect(error("https://user:pass@example.com")).toMatch(/username or password/i);
  });

  it("rejects non-standard ports", () => {
    expect(error("https://example.com:8443")).toMatch(/port/i);
  });

  it.each(["example", "exa mple.com", "-example.com", "example.c", "https://"])("rejects malformed %j", (input) => {
    expect(parseWebsiteUrl(input).success).toBe(false);
  });

  it("rejects absurdly long input", () => {
    expect(error(`example.com/${"a".repeat(2100)}`)).toMatch(/too long/i);
  });
});
