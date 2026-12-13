import type { WebsiteUrl } from "@/lib/validation";
import type { Coverage } from "@/lib/intelligence/coverage";
import type { Hero } from "@/lib/intelligence/hero";
import { AppError } from "@/lib/server/app-error";
import { getLimits } from "@/lib/server/env";
import { detectHero, heroFromStructure, HERO_PROBE_SCRIPT, parseProbe } from "@/lib/server/extraction/hero";
import { mapSite, scrapePage, type FirecrawlDeps, type ScrapedPage } from "@/lib/server/extraction/firecrawl";
import { PAGE_TYPES, registrableDomain, selectPages, type PageType, type SubpageType } from "@/lib/server/extraction/discovery";
import { assertSafeFetchedUrl, type LookupFn } from "@/lib/server/url-safety";

export type { PageType } from "@/lib/server/extraction/discovery";

/**
 * Bounded website extraction.
 *
 * 1. The homepage (with navigation and calls to action) is scraped in a real
 *    browser, with a screenshot and a measurement of the hero, while the
 *    site map is fetched in parallel.
 * 2. Relevant pages are discovered from the homepage's links and the site
 *    map, then a prioritised, budgeted set is read two at a time (the
 *    Firecrawl free plan allows two concurrent browsers).
 * 3. Every page that couldn't be read, and every page type we looked for and
 *    didn't find, is recorded in the coverage report.
 *
 * Homepage failure fails the stage; sub-page failures never do.
 */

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
  /** Homepage only: the hero as rendered. Null for other pages and older analyses. */
  hero?: Hero | null;
};

export type ExtractionResult = {
  sources: ExtractedSource[];
  skippedPages: Array<{ url: string; reason: string }>;
  coverage: Coverage;
};

export type ExtractionDeps = FirecrawlDeps & {
  scrape?: typeof scrapePage;
  map?: typeof mapSite;
  lookup?: LookupFn;
  now?: () => Date;
  /** Absolute time (ms) after which no new sub-page is started. */
  deadline?: number;
  clock?: () => number;
};

const HOMEPAGE_TIMEOUT_MS = 30_000;
const SUBPAGE_TIMEOUT_MS = 15_000;
const MAP_TIMEOUT_MS = 12_000;
const HOMEPAGE_MAX_CHARS = 24_000;
/** Pricing tables are long and matter: they get the biggest sub-page budget. */
const MAX_CHARS: Record<SubpageType, number> = {
  pricing: 18_000,
  features: 9_000,
  use_cases: 7_000,
  customers: 6_000,
  integrations: 6_000,
  docs: 6_000,
  about: 5_000,
  faq: 7_000,
};
/** Total text sent to the model, across all pages: bounds tokens per analysis. */
const TOTAL_MAX_CHARS = 80_000;
const SUBPAGE_CONCURRENCY = 2;
/** Don't start a sub-page with less time than this left in the request. */
const SUBPAGE_TIME_RESERVE_MS = 17_000;
export const MIN_WORDS = 40;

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
    hero: null,
  };
}

/** Runs tasks with at most `limit` in flight; tasks receive whether time remains. */
async function pool<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<Array<PromiseSettledResult<R>>> {
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: "fulfilled", value: await run(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

class SkipError extends Error {
  constructor(readonly reason: Coverage["skipped"][number]["reason"], message: string) {
    super(message);
  }
}

export async function extractWebsite(website: WebsiteUrl, deps: ExtractionDeps = {}): Promise<ExtractionResult> {
  const scrape = deps.scrape ?? scrapePage;
  const map = deps.map ?? mapSite;
  const now = deps.now ?? (() => new Date());
  const clock = deps.clock ?? Date.now;
  const deadline = deps.deadline ?? clock() + 55_000;
  const firecrawl: FirecrawlDeps = { fetch: deps.fetch, apiKey: deps.apiKey };
  const budget = getLimits().websiteMaxSubpages;

  // The site map costs one credit and runs alongside the homepage. It's optional.
  const mapped = budget > 0
    ? map({ url: website.url, limit: 300, timeoutMs: MAP_TIMEOUT_MS }, firecrawl).catch(() => null)
    : Promise.resolve(null);

  let homepage: ScrapedPage;
  try {
    homepage = await scrape(
      { url: website.url, fullPage: true, screenshot: true, timeoutMs: HOMEPAGE_TIMEOUT_MS, probeScript: HERO_PROBE_SCRIPT },
      firecrawl,
    );
  } catch (error) {
    // One retry for transient provider errors or a timeout, without the extras that could
    // have caused it (screenshot, script), and only within the request's own deadline.
    if (!(error instanceof AppError) || (error.code !== "extraction_failed" && error.code !== "unreachable")) throw error;
    const left = deadline - clock() - 5_000;
    // The request itself may take its timeout plus ~10 s of provider and transport grace.
    if (left < 20_000) throw error;
    homepage = await scrape({ url: website.url, fullPage: true, screenshot: false, timeoutMs: Math.min(HOMEPAGE_TIMEOUT_MS, left - 10_000) }, firecrawl);
  }

  await assertUsableHomepage(homepage, deps.lookup);

  const home = toSource(homepage, "S1", "homepage", HOMEPAGE_MAX_CHARS, now());
  const metaWords = wordCount(`${home.title ?? ""} ${home.description ?? ""}`);
  if (wordCount(home.content) + metaWords < MIN_WORDS) {
    throw new AppError("insufficient_content", `Homepage has ${wordCount(home.content)} words`);
  }
  const probe = parseProbe(homepage.scriptResult);
  home.hero = (probe ? detectHero(probe) : null) ?? heroFromStructure(homepage.markdown);

  const sitemap = await mapped;
  const homeUrl = homepage.finalUrl;
  const homeDomain = registrableDomain(new URL(homeUrl).hostname);
  const links = [
    ...homepage.links.map((url) => ({ url, linked: true })),
    ...(sitemap ?? []).map((link) => ({ url: link.url, title: link.title, linked: false })),
  ];
  const discovered = selectPages(homeUrl, links, 50);
  const candidates = selectPages(homeUrl, links, budget);

  let remainingChars = TOTAL_MAX_CHARS - home.content.length;
  const settled = await pool(candidates, SUBPAGE_CONCURRENCY, async (candidate) => {
    if (clock() > deadline - SUBPAGE_TIME_RESERVE_MS) throw new SkipError("time", "request time budget used");
    let page: ScrapedPage;
    try {
      page = await scrape({ url: candidate.url, fullPage: false, screenshot: false, timeoutMs: SUBPAGE_TIMEOUT_MS }, firecrawl);
    } catch (error) {
      throw new SkipError("failed", error instanceof Error ? error.message : String(error));
    }
    try {
      await assertSafeFetchedUrl(page.finalUrl, deps.lookup);
    } catch {
      throw new SkipError("off_site", "redirected to an unsafe address");
    }
    if (registrableDomain(new URL(page.finalUrl).hostname) !== homeDomain) throw new SkipError("off_site", "redirected off-site");
    if (page.statusCode !== null && page.statusCode >= 400) throw new SkipError("failed", `HTTP ${page.statusCode}`);
    if (looksLikeChallenge(page)) throw new SkipError("blocked", "challenge page");
    if (wordCount(page.markdown) < 20) throw new SkipError("empty", "no usable content");
    return page;
  });

  const sources = [home];
  const skipped: Coverage["skipped"] = [];
  settled.forEach((result, index) => {
    const candidate = candidates[index];
    if (result.status === "rejected") {
      const reason = result.reason instanceof SkipError ? result.reason.reason : "failed";
      skipped.push({ url: candidate.url, type: candidate.type, reason });
      return;
    }
    if (sources.some((source) => source.url === result.value.finalUrl)) return;
    const allowance = Math.min(MAX_CHARS[candidate.type as SubpageType], remainingChars);
    if (allowance < 1_500) {
      skipped.push({ url: candidate.url, type: candidate.type, reason: "budget" });
      return;
    }
    const source = toSource(result.value, `S${sources.length + 1}`, candidate.type, allowance, now());
    remainingChars -= source.content.length;
    sources.push(source);
  });
  for (const candidate of discovered) {
    if (!candidates.includes(candidate) && !candidates.some((picked) => picked.url === candidate.url)) {
      skipped.push({ url: candidate.url, type: candidate.type, reason: "budget" });
    }
  }

  const foundTypes = new Set(discovered.map((candidate) => candidate.type));
  const coverage: Coverage = {
    discovered: discovered.length,
    budget,
    sitemapUsed: sitemap !== null,
    heroMethod: home.hero?.method ?? "none",
    skipped: skipped.slice(0, 40),
    notFound: (["pricing", "features", "use_cases", "customers"] as const).filter((type) => !foundTypes.has(type)),
  };

  return {
    sources,
    skippedPages: skipped.filter((entry) => entry.reason !== "budget").map((entry) => ({ url: entry.url, reason: entry.reason })),
    coverage,
  };
}

export { PAGE_TYPES };
