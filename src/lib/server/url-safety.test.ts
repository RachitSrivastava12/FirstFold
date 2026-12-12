import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/server/app-error";
import { assertPublicHost, isPublicAddress, isSameSite, resolveSafeWebsite, type LookupFn } from "@/lib/server/url-safety";

const resolvesTo =
  (...addresses: string[]): LookupFn =>
  async () =>
    addresses.map((address) => ({ address }));

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return "ok";
}

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "198.18.0.1",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::a00:1",
    "2002:c0a8:101::1",
    "not-an-ip",
  ])("blocks %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["93.184.216.34", "1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:93.184.216.34"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("assertPublicHost", () => {
  it("passes when every address is public", async () => {
    expect(await codeOf(assertPublicHost("example.com", resolvesTo("93.184.216.34", "2606:2800:220:1::")))).toBe("ok");
  });

  it("rejects a domain that resolves to a private address (DNS-based SSRF)", async () => {
    expect(await codeOf(assertPublicHost("evil.example.org", resolvesTo("10.0.0.5")))).toBe("unsafe_url");
  });

  it("rejects when any one of several addresses is private", async () => {
    expect(await codeOf(assertPublicHost("mixed.example.org", resolvesTo("93.184.216.34", "127.0.0.1")))).toBe("unsafe_url");
  });

  it("rejects cloud metadata addresses", async () => {
    expect(await codeOf(assertPublicHost("meta.example.org", resolvesTo("169.254.169.254")))).toBe("unsafe_url");
  });

  it("rejects IP literals outright", async () => {
    expect(await codeOf(assertPublicHost("93.184.216.34", resolvesTo("93.184.216.34")))).toBe("unsafe_url");
  });

  it("reports domains that don't exist", async () => {
    const nxdomain: LookupFn = async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    };
    expect(await codeOf(assertPublicHost("nope.example.org", nxdomain))).toBe("dns_not_found");
  });

  it("reports other DNS failures as unreachable", async () => {
    const servfail: LookupFn = async () => {
      throw Object.assign(new Error("queryA ESERVFAIL"), { code: "ESERVFAIL" });
    };
    expect(await codeOf(assertPublicHost("flaky.example.org", servfail))).toBe("unreachable");
  });
});

describe("resolveSafeWebsite", () => {
  it("normalises and verifies a public site", async () => {
    await expect(resolveSafeWebsite("www.acme.io", resolvesTo("93.184.216.34"))).resolves.toEqual({
      url: "https://www.acme.io/",
      hostname: "acme.io",
    });
  });

  it("classifies local addresses as unsafe without a DNS lookup", async () => {
    const lookup: LookupFn = async () => {
      throw new Error("should not be called");
    };
    expect(await codeOf(resolveSafeWebsite("http://localhost:8080", lookup))).toBe("unsafe_url");
    expect(await codeOf(resolveSafeWebsite("http://192.168.0.1", lookup))).toBe("unsafe_url");
  });

  it("classifies malformed input as invalid", async () => {
    expect(await codeOf(resolveSafeWebsite("not a url", resolvesTo("1.1.1.1")))).toBe("invalid_url");
  });
});

describe("isSameSite", () => {
  it("treats www and apex as the same site", () => {
    expect(isSameSite("www.acme.io", "acme.io")).toBe(true);
    expect(isSameSite("ACME.io.", "www.acme.io")).toBe(true);
  });

  it("treats other subdomains and lookalikes as different", () => {
    expect(isSameSite("blog.acme.io", "acme.io")).toBe(false);
    expect(isSameSite("acme.io.evil.com", "acme.io")).toBe(false);
  });
});
