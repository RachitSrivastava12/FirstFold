import { describe, expect, it } from "vitest";
import type { Competitor } from "@/lib/intelligence/opportunities";
import { compareCapabilities, entryPrice, pricingPageRead } from "@/lib/workspace/market";

const competitor = (name: string, capabilities: Array<[string, string]>, pagesRead = [`https://${name}.example/`]): Competitor => ({
  name, domain: `${name}.example`, url: `https://${name}.example/`, kind: "direct", basis: "public", positioning: null, overlap: [], retrievedAt: null,
  profile: { audience: null, capabilities: capabilities.map(([capability, text]) => ({ name: capability, quote: { text, url: `https://${name}.example/` } })), pricing: { model: "not_published", summary: null, quote: null }, sharedCapabilities: [], pagesRead },
});

// From the SendURL production run: four competitors whose "overlap" text was identical.
const OURS = ["Custom branded domains for short links.", "Real-time click analytics including country, device, and referrer.", "QR code generation for every link.", "REST API for programmatic link management."];

describe("competitor comparison", () => {
  it("gives each competitor its own overlap and emphasis, in its own words", () => {
    const shortio = compareCapabilities(competitor("short", [["Custom domain support", "Create branded short links with your custom domain"], ["A/B testing", "run A/B tests"], ["QR codes", "QR codes"]]), OURS);
    const rebrandly = compareCapabilities(competitor("rebrandly", [["Link protection and expiration", "50 Password Protected Links"], ["API link management", "Join 100k+ developers managing their links via API."]]), OURS);
    expect(shortio.shared.map((item) => item.name)).toEqual(["Custom domain support", "QR codes"]);
    expect(shortio.theirs.map((item) => item.name)).toEqual(["A/B testing"]);
    expect(rebrandly.shared.map((item) => item.name)).toEqual(["API link management"]);
    expect(rebrandly.theirs.map((item) => item.name)).toEqual(["Link protection and expiration"]);
  });

  it("reports nothing when the competitor's pages stated no capabilities", () => {
    expect(compareCapabilities(competitor("x", []), OURS)).toEqual({ shared: [], theirs: [] });
  });
});

describe("pricing at a glance", () => {
  it("finds the entry price and a free tier", () => {
    expect(entryPrice("$10/month Core; $29/month Growth; $199/month Premium; free tier")).toEqual({ from: "$10/mo", freeTier: true });
    expect(entryPrice("Pro €8 per user")).toEqual({ from: "€8/user", freeTier: false });
    expect(entryPrice(null)).toEqual({ from: null, freeTier: false });
    expect(entryPrice("Contact sales")).toEqual({ from: null, freeTier: false });
  });

  it("links the pricing page research read, so an unpublished price can be checked", () => {
    expect(pricingPageRead(competitor("tiny", [], ["https://tiny.example/", "https://tiny.example/app/pricing"]))).toBe("https://tiny.example/app/pricing");
    expect(pricingPageRead(competitor("tiny", []))).toBeNull();
  });
});
