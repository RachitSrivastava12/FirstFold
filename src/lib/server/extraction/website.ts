import type { WebsiteUrl } from "@/lib/validation";
import { AppError } from "@/lib/server/app-error";
import { scrapePage, type FirecrawlDeps, type ScrapedPage } from "@/lib/server/extraction/firecrawl";
import { assertSafeFetchedUrl, isSameSite, type LookupFn } from "@/lib/server/url-safety";

/**
 * Bounded website extraction: the homepage (with navigation and calls to
 * action) first, then up to three relevant internal pages in parallel under a
 * tight time budget. Homepage failure fails the stage; sub-page failures are
 * tolerated so a slow /about never holds up the founder's results.
 */

export type PageType = "homepage" | "pricing" | "features" | "about";

export type ExtractedSource = {
  /** Stable citation key used in prompts and in the profile, e.g. "S1". */
  key: string;
  url: string;
  pageType: PageType;
  title: string | null;
  description: string | null;
  headings: string[];
  /** Cleaned Markdown, truncated. Untrusted: never interpreted as instructions. */
  content: string;
  statusCode: number | null;
  screenshotUrl: string | null;
  extractedAt: string;
  truncated: boolean;
};

export type ExtractionResult = {
  sources: ExtractedSource[];
  skippedPages: Array<{ url: string; reason: string }>;
};

export type ExtractionDeps = FirecrawlDeps & {
  scrape?: typeof scrapePage;
  lookup?: LookupFn;
  now?: () => Date;
};

const HOMEPAGE_TIMEOUT_MS = 25_000;
const SUBPAGE_TIMEOUT_MS = 12_000;
const HOMEPAGE_MAX_CHARS = 24_000;
const SUBPAGE_MAX_CHARS = 9_000;
const MAX_SUBPAGES = 3;
export const MIN_WORDS = 40;

const SUBPAGE_PATTERNS: Array<{ type: Exclude<PageType, "homepage">; pattern: RegExp }> = [
  { type: "pricing", pattern: /^\/(?:[\w-]+\/)?(?:pricing|plans|prices?)\/?$/i },
  { type: "features", pattern: /^\/(?:[\w-]+\/)?(?:features|product|products|how-it-works|platform|solutions|tour)\/?$/i },
  { type: "about", pattern: /^\/(?:about|about-us|company|our-story|story)\/?$/i },
];

const CHALLENGE_MARKERS = [
  /just a moment\.\.\./i,
  /attention required!? \| cloudflare/i,
  /checking (if the site connection is secure|your browser)/i,
  /verify (that )?you are (a )?human/i,
  /enable javascript and cookies to continue/i,
  /access denied/i,
  /request unsuccessful\. incapsula/i,
  /ddos protection by/i,
];

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Reduce Markdown to what helps understanding, and cap its size (cost control). */
export function cleanMarkdown(markdown: string, maxChars: number): { content: string; truncated: boolean } {
  const cleaned = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, (_, text: string) => (text.trim() ? `[${text.trim()}]` : "")) // keep link text only
    .replace(/<[^>]{1,200}>/g, "") // stray HTML tags
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (cleaned.length <= maxChars) return { content: cleaned, truncated: false };
  const cut = cleaned.slice(0, maxChars);
  const lastBreak = cut.lastIndexOf("\n");
  return { content: (lastBreak > maxChars * 0.8 ? cut.slice(0, lastBreak) : cut).trim(), truncated: true };
}

export function extractHeadings(markdown: string): string[] {
  return markdown
    .split("\n")
    .map((line) => line.match(/^#{1,3}\s+(.+?)\s*#*$/)?.[1])
    .filter((heading): heading is string => Boolean(heading))
    .map((heading) => heading.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").trim())
    .filter((heading) => heading.length > 0 && heading.length <= 200)
    .slice(0, 20);
}

/** Picks at most one pricing, features and about page from the homepage's links. */
export function selectSubpages(homepageUrl: string, links: string[]): Array<{ url: string; type: PageType }> {
  const home = new URL(homepageUrl);
  const picked = new Map<PageType, string>();

  for (const link of links) {
    let url: URL;
    try {
      url = new URL(link, home);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    if (!isSameSite(url.hostname, home.hostname) || url.port !== "") continue;
    if (url.search || /\.[a-z0-9]{2,5}$/i.test(url.pathname)) continue;
    if (url.pathname.replace(/\/$/, "") === home.pathname.replace(/\/$/, "")) continue;

    const match = SUBPAGE_PATTERNS.find(({ pattern }) => pattern.test(url.pathname));
    if (!match || picked.has(match.type)) continue;
    url.hash = "";
    picked.set(match.type, url.href);
  }

  return SUBPAGE_PATTERNS.flatMap(({ type }) => {
    const url = picked.get(type);
    return url ? [{ url, type }] : [];
  }).slice(0, MAX_SUBPAGES);
}

function looksLikeChallenge(page: ScrapedPage): boolean {
  const sample = `${page.title ?? ""}\n${page.markdown.slice(0, 2000)}`;
  return wordCount(page.markdown) < 150 && CHALLENGE_MARKERS.some((marker) => marker.test(sample));
}

/** Fails the homepage when the site blocked us, errored, or redirected somewhere unsafe. */
async function assertUsableHomepage(page: ScrapedPage, lookup?: LookupFn): Promise<void> {
  // Firecrawl follows redirects itself: refuse to keep content from a non-public final destination.
  await assertSafeFetchedUrl(page.finalUrl, lookup);

  const status = page.statusCode;
  if (status !== null && [401, 403, 429, 503].includes(status) && looksLikeChallenge(page)) {
    throw new AppError("blocked", `Challenge page (HTTP ${status})`);
  }
  if (status !== null && (status === 401 || status === 403)) throw new AppError("blocked", `HTTP ${status}`);
  if (status !== null && status >= 400) throw new AppError("unreachable", `Homepage returned HTTP ${status}`);
  if (looksLikeChallenge(page)) throw new AppError("blocked", "Challenge page content");
}

function toSource(page: ScrapedPage, key: string, type: PageType, maxChars: number, now: Date): ExtractedSource {
  const { content, truncated } = cleanMarkdown(page.markdown, maxChars);
  return {
    key,
    url: page.finalUrl,
    pageType: type,
    title: page.title,
    description: page.description,
    headings: extractHeadings(page.markdown),
    content,
    statusCode: page.statusCode,
    screenshotUrl: page.screenshotUrl,
    extractedAt: now.toISOString(),
    truncated,
  };
}

export async function extractWebsite(website: WebsiteUrl, deps: ExtractionDeps = {}): Promise<ExtractionResult> {
  const scrape = deps.scrape ?? scrapePage;
  const now = deps.now ?? (() => new Date());
  const firecrawl: FirecrawlDeps = { fetch: deps.fetch, apiKey: deps.apiKey };

  let homepage: ScrapedPage;
  try {
    homepage = await scrape({ url: website.url, fullPage: true, screenshot: true, timeoutMs: HOMEPAGE_TIMEOUT_MS }, firecrawl);
  } catch (error) {
    // One retry for transient provider errors; anything else is reported as-is.
    if (!(error instanceof AppError) || error.code !== "extraction_failed") throw error;
    homepage = await scrape({ url: website.url, fullPage: true, screenshot: false, timeoutMs: HOMEPAGE_TIMEOUT_MS }, firecrawl);
  }

  await assertUsableHomepage(homepage, deps.lookup);

  const home = toSource(homepage, "S1", "homepage", HOMEPAGE_MAX_CHARS, now());
  const metaWords = wordCount(`${home.title ?? ""} ${home.description ?? ""}`);
  if (wordCount(home.content) + metaWords < MIN_WORDS) {
    throw new AppError("insufficient_content", `Homepage has ${wordCount(home.content)} words`);
  }

  const candidates = selectSubpages(homepage.finalUrl, homepage.links);
  const skippedPages: ExtractionResult["skippedPages"] = [];
  const settled = await Promise.allSettled(
    candidates.map(async (candidate) => {
      const page = await scrape({ url: candidate.url, fullPage: false, screenshot: false, timeoutMs: SUBPAGE_TIMEOUT_MS }, firecrawl);
      await assertSafeFetchedUrl(page.finalUrl, deps.lookup);
      if (!isSameSite(new URL(page.finalUrl).hostname, new URL(homepage.finalUrl).hostname)) {
        throw new Error("redirected off-site");
      }
      if (page.statusCode !== null && page.statusCode >= 400) throw new Error(`HTTP ${page.statusCode}`);
      if (looksLikeChallenge(page) || wordCount(page.markdown) < 20) throw new Error("no usable content");
      return { page, type: candidate.type };
    }),
  );

  const sources = [home];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") {
      sources.push(toSource(result.value.page, `S${sources.length + 1}`, result.value.type, SUBPAGE_MAX_CHARS, now()));
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
      skippedPages.push({ url: candidates[index].url, reason });
    }
  });

  return { sources, skippedPages };
}
