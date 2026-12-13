import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/server/app-error";
import type { ScrapedPage, ScrapeOptions } from "@/lib/server/extraction/firecrawl";
import { scrapePage } from "@/lib/server/extraction/firecrawl";
import { cleanMarkdown, extractHeadings, extractWebsite } from "@/lib/server/extraction/website";
import { selectPages } from "@/lib/server/extraction/discovery";
import type { LookupFn } from "@/lib/server/url-safety";

const publicDns: LookupFn = async () => [{ address: "93.184.216.34" }];
const website = { url: "https://acme.io/", hostname: "acme.io" };
const words = (count: number) => Array.from({ length: count }, (_, i) => `word${i}`).join(" ");

function page(overrides: Partial<ScrapedPage> = {}): ScrapedPage {
  return {
    requestedUrl: "https://acme.io/",
    finalUrl: "https://acme.io/",
    statusCode: 200,
    title: "Acme — invoicing for freelancers",
    description: "Send invoices in seconds.",
    language: "en",
    ogSiteName: "Acme",
    publishedTime: null,
    markdown: `# Invoicing for freelancers\n\n${words(120)}`,
    links: ["https://acme.io/pricing", "https://acme.io/features", "https://acme.io/about", "https://acme.io/blog/post"],
    screenshotUrl: "https://cdn.firecrawl.dev/shot.png",
    warning: null,
    scriptResult: null,
    ...overrides,
  };
}

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
    return "ok";
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}

describe("selectPages", () => {
  it("picks at most one pricing, features and about page on the same site", () => {
    expect(
      selectPages("https://acme.io/", [
        "https://acme.io/pricing",
        "https://www.acme.io/plans",
        "/features",
        "https://acme.io/about-us",
        "https://acme.io/login",
        "https://evil.example.org/pricing",
        "https://acme.io/pricing?ref=nav",
        "https://acme.io/brochure.pdf",
        "mailto:hi@acme.io",
        "https://acme.io:8080/features",
      ].map(url => ({ url, linked: true })), 3).map(({ url, type }) => ({ url, type })),
    ).toEqual([
      { url: "https://acme.io/pricing", type: "pricing" },
      { url: "https://acme.io/features", type: "features" },
      { url: "https://acme.io/about-us", type: "about" },
    ]);
  });

  it("returns nothing when there are no relevant links", () => {
    expect(selectPages("https://acme.io/", ["https://acme.io/blog", "https://twitter.com/acme", "https://acme.io/privacy", "https://acme.io/sign-in"].map(url => ({ url, linked: true })), 3)).toEqual([]);
  });

  it("reads example and demo pages, and falls back to shallow linked pages a site names its own way", () => {
    const picked = (links: string[], linked = true) => selectPages("https://acme.io/", links.map((url) => ({ url, linked })), 4).map(({ url, type }) => ({ url, type }));
    expect(picked(["https://acme.io/example", "https://acme.io/demo"])).toEqual([
      { url: "https://acme.io/demo", type: "features" },
      { url: "https://acme.io/example", type: "features" },
    ]);
    // Only one typed page: up to two pages in total, shallow and linked from the homepage, never legal or login pages.
    expect(picked(["https://acme.io/pricing", "https://acme.io/how", "https://acme.io/terms", "https://acme.io/blog", "https://acme.io/a/b/c"])).toEqual([
      { url: "https://acme.io/pricing", type: "pricing" },
      { url: "https://acme.io/how", type: "features" },
    ]);
    // Sitemap-only pages are never used as a fallback.
    expect(picked(["https://acme.io/how"], false)).toEqual([]);
  });
});

describe("cleanMarkdown and headings", () => {
  it("strips images and link targets, keeps link text, and truncates", () => {
    const { content, truncated } = cleanMarkdown("![logo](data:image/png;base64,AAAA)\n[Start trial](https://acme.io/signup)\n\n\n\nText", 1000);
    expect(content).toBe("[Start trial]\n\nText");
    expect(truncated).toBe(false);
    expect(cleanMarkdown("a".repeat(50), 10)).toMatchObject({ truncated: true });
  });

  it("extracts headings without Markdown syntax", () => {
    expect(extractHeadings("# Hello **world**\ntext\n## [Pricing](/pricing)\n#### too deep")).toEqual(["Hello world", "Pricing"]);
  });
});

describe("extractWebsite", () => {
  it("reads the homepage plus relevant sub-pages and cites them S1..Sn", async () => {
    const scrape = vi.fn(async (options: ScrapeOptions) =>
      page({ requestedUrl: options.url, finalUrl: options.url, markdown: `# ${options.url}\n\n${words(80)}` }),
    );
    const result = await extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns });

    expect(result.sources.map((source) => [source.key, source.pageType])).toEqual([
      ["S1", "homepage"],
      ["S2", "pricing"],
      ["S3", "features"],
      ["S4", "about"],
    ]);
    expect(scrape.mock.calls[0][0]).toMatchObject({ url: "https://acme.io/", fullPage: true, screenshot: true });
    expect(scrape.mock.calls[1][0]).toMatchObject({ fullPage: false, screenshot: false });
    expect(result.sources[0].screenshotUrl).toBe("https://cdn.firecrawl.dev/shot.png");
  });

  it("tolerates failing sub-pages without failing the stage", async () => {
    const scrape = vi.fn(async (options: ScrapeOptions) => {
      if (options.url.endsWith("/pricing")) throw new AppError("unreachable", "timeout");
      if (options.url.endsWith("/about")) return page({ finalUrl: options.url, statusCode: 404 });
      return page({ finalUrl: options.url });
    });
    const result = await extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns });
    expect(result.sources.map((source) => source.pageType)).toEqual(["homepage", "features"]);
    expect(result.skippedPages).toHaveLength(2);
  });

  it("refuses content when the site redirects to a private address", async () => {
    const scrape = vi.fn(async () => page({ finalUrl: "http://169.254.169.254/latest/meta-data" }));
    expect(await codeOf(extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns }))).toBe("unsafe_url");
  });

  it("refuses content when the redirect target resolves privately", async () => {
    const scrape = vi.fn(async () => page({ finalUrl: "https://internal.acme-corp.net/" }));
    const lookup: LookupFn = async (host) => [{ address: host === "internal.acme-corp.net" ? "10.0.0.8" : "93.184.216.34" }];
    expect(await codeOf(extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup }))).toBe("unsafe_url");
  });

  it("detects bot-protection challenge pages", async () => {
    const scrape = vi.fn(async () =>
      page({ statusCode: 403, title: "Just a moment...", markdown: "Just a moment... Checking your browser", links: [] }),
    );
    expect(await codeOf(extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns }))).toBe("blocked");
  });

  it("reports unreachable sites", async () => {
    const scrape = vi.fn(async () => page({ statusCode: 502, markdown: "Bad gateway", links: [] }));
    expect(await codeOf(extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns }))).toBe("unreachable");
  });

  it("reports pages with too little content", async () => {
    const scrape = vi.fn(async () => page({ title: "Acme", description: null, markdown: "Coming soon", links: [] }));
    expect(await codeOf(extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns }))).toBe(
      "insufficient_content",
    );
  });

  it("retries the homepage once on a transient provider error", async () => {
    const scrape = vi
      .fn()
      .mockRejectedValueOnce(new AppError("extraction_failed", "500"))
      .mockResolvedValue(page({ links: [] }));
    const result = await extractWebsite(website, { scrape: scrape as typeof scrapePage, lookup: publicDns });
    expect(scrape).toHaveBeenCalledTimes(2);
    expect(result.sources).toHaveLength(1);
  });
});

describe("scrapePage (Firecrawl client)", () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it("calls Firecrawl v2 with bounded options and maps the response", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      reply({
        success: true,
        data: {
          markdown: "# Hi",
          links: ["https://acme.io/pricing"],
          screenshot: "https://cdn.example.com/s.png",
          metadata: { title: "Acme", url: "https://acme.io/", statusCode: 200 },
        },
      }),
    );
    const result = await scrapePage({ url: "https://acme.io", fullPage: true, screenshot: true, timeoutMs: 20_000 }, { fetch, apiKey: "fc-test" });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.firecrawl.dev/v2/scrape");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ url: "https://acme.io", onlyMainContent: false, timeout: 20_000 });
    expect(body.formats).toContainEqual(expect.objectContaining({ type: "screenshot" }));
    expect(result).toMatchObject({ finalUrl: "https://acme.io/", statusCode: 200, title: "Acme", screenshotUrl: "https://cdn.example.com/s.png" });
  });

  it.each([
    [402, { success: false, error: "Payment required" }, "budget_exceeded"],
    [429, { error: "Rate limit" }, "provider_busy"],
    [408, { success: false, code: "SCRAPE_TIMEOUT" }, "unreachable"],
    [200, { success: false, code: "SCRAPE_DNS_RESOLUTION_ERROR" }, "dns_not_found"],
    [500, { success: false, code: "SCRAPE_ALL_ENGINES_FAILED" }, "unreachable"],
    [500, { success: false, code: "UNKNOWN_ERROR" }, "extraction_failed"],
    [401, { success: false, error: "Unauthorized" }, "config_missing"],
  ])("maps HTTP %s %j to %s", async (status, body, code) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply(body, status));
    expect(await codeOf(scrapePage({ url: "https://acme.io", fullPage: false, screenshot: false, timeoutMs: 1000 }, { fetch, apiKey: "k" }))).toBe(code);
  });
});
