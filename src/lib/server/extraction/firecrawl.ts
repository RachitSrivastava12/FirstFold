import { AppError } from "@/lib/server/app-error";
import { getFirecrawlApiKey } from "@/lib/server/env";

/**
 * Minimal Firecrawl v2 client (docs.firecrawl.dev, verified 2026-12-12).
 *
 * - POST /v2/scrape: 1 credit per page. html, links, screenshot and actions
 *   carry no surcharge. Returns HTTP 200 with `success: true` even when the
 *   target page itself failed, so the page's `metadata.statusCode` is checked.
 * - POST /v2/map: 1 credit per call. Lists a site's URLs (sitemap + links).
 * - POST /v2/search: 2 credits per 10 results (rounded up per 10).
 *
 * Free plan: 10 requests/min on each endpoint and 2 concurrent browsers, so
 * callers keep concurrency at 2 and treat 429 as "slow down", never as fatal.
 */

const BASE = "https://api.firecrawl.dev/v2";

export type ScrapeOptions = {
  url: string;
  /** Keep navigation, header and footer (useful on the homepage for CTAs). */
  fullPage: boolean;
  screenshot: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Runs this script in the rendered page; its return value lands in `scriptResult`. */
  probeScript?: string;
  /** Accept Firecrawl's cached copy up to this age (ms). */
  maxAgeMs?: number;
};

export type ScrapedPage = {
  requestedUrl: string;
  /** Final URL after redirects, as reported by Firecrawl. */
  finalUrl: string;
  statusCode: number | null;
  title: string | null;
  description: string | null;
  language: string | null;
  ogSiteName: string | null;
  /** The page's own published-time metadata, when it declares one. Never the retrieval date. */
  publishedTime: string | null;
  markdown: string;
  links: string[];
  screenshotUrl: string | null;
  warning: string | null;
  /** Return value of `probeScript`, when one ran. Untrusted. */
  scriptResult: unknown;
};

type FirecrawlResponse = {
  success?: boolean;
  error?: string;
  code?: string;
  data?: {
    markdown?: string;
    links?: string[];
    screenshot?: string | null;
    warning?: string | null;
    actions?: { javascriptReturns?: Array<{ type?: string; value?: unknown } | unknown> };
    metadata?: {
      title?: string | string[];
      description?: string | string[];
      language?: string | string[];
      ogSiteName?: string | string[];
      publishedTime?: string | string[];
      "article:published_time"?: string | string[];
      sourceURL?: string;
      url?: string;
      statusCode?: number;
      error?: string | null;
    };
  };
};

export type FirecrawlDeps = { fetch?: typeof fetch; apiKey?: string };

/** An ISO date string, or null when absent or unparseable. */
function validDate(value: string | null): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function first(value: string | string[] | undefined): string | null {
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() ? text.trim() : null;
}

export async function scrapePage(options: ScrapeOptions, deps: FirecrawlDeps = {}): Promise<ScrapedPage> {
  const apiKey = deps.apiKey ?? getFirecrawlApiKey();
  const fetchImpl = deps.fetch ?? fetch;

  const formats: Array<string | Record<string, unknown>> = ["markdown", "links"];
  if (options.screenshot) {
    formats.push({ type: "screenshot", fullPage: false, viewport: { width: 1280, height: 800 } });
  }

  const body: Record<string, unknown> = {
    url: options.url,
    formats,
    onlyMainContent: !options.fullPage,
    timeout: options.timeoutMs,
    blockAds: true,
    removeBase64Images: true,
    // Reuse a recent cached copy when Firecrawl has one: faster and cheaper.
    maxAge: options.maxAgeMs ?? 6 * 60 * 60 * 1000,
    parsers: [],
  };
  if (options.probeScript) {
    // Give client-rendered pages a moment, then measure. Actions bypass Firecrawl's cache.
    body.actions = [
      { type: "wait", milliseconds: 1500 },
      { type: "executeJavascript", script: options.probeScript },
    ];
  }

  const json = await firecrawlPost<FirecrawlResponse>("scrape", body, options.timeoutMs + 8_000, options.signal, { apiKey, fetchImpl });
  if (!json.data) throw new AppError("extraction_failed", "Firecrawl scrape returned no data");

  const { data } = json;
  const firstReturn = data.actions?.javascriptReturns?.[0];
  const metadata = data.metadata ?? {};
  return {
    requestedUrl: options.url,
    finalUrl: metadata.url ?? metadata.sourceURL ?? options.url,
    statusCode: typeof metadata.statusCode === "number" ? metadata.statusCode : null,
    title: first(metadata.title),
    description: first(metadata.description),
    language: first(metadata.language),
    ogSiteName: first(metadata.ogSiteName),
    publishedTime: validDate(first(metadata.publishedTime) ?? first(metadata["article:published_time"])),
    markdown: data.markdown ?? "",
    links: Array.isArray(data.links) ? data.links.filter((link): link is string => typeof link === "string") : [],
    screenshotUrl: typeof data.screenshot === "string" && /^https:\/\//.test(data.screenshot) ? data.screenshot : null,
    warning: data.warning ?? null,
    scriptResult:
      firstReturn && typeof firstReturn === "object" && "value" in firstReturn ? (firstReturn as { value: unknown }).value : (firstReturn ?? null),
  };
}

const HARD_DEADLINE_GRACE_MS = 2_000;

/** One authenticated POST with timeout and failure classification. Never logs the key. */
async function firecrawlPost<T extends { success?: boolean; error?: string; code?: string }>(
  path: "scrape" | "map" | "search",
  body: Record<string, unknown>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  { apiKey, fetchImpl }: { apiKey: string; fetchImpl: typeof fetch },
): Promise<T> {
  const controller = new AbortController();
  const signals = [AbortSignal.timeout(timeoutMs), controller.signal];
  if (signal) signals.push(signal);

  // A hard deadline over the whole exchange (connect, headers and body). The abort
  // signal alone once let a scrape hang for 207 s in a live benchmark (2026-12-13):
  // this settles the call even if the transport ignores the abort.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hardDeadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AppError("unreachable", `Firecrawl ${path} request exceeded ${timeoutMs + HARD_DEADLINE_GRACE_MS} ms`));
    }, timeoutMs + HARD_DEADLINE_GRACE_MS);
  });
  const exchange = async (): Promise<{ response: Response; json: T | null }> => {
    let response: Response;
    try {
      response = await fetchImpl(`${BASE}/${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any(signals),
        cache: "no-store",
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new AppError(timedOut ? "unreachable" : "extraction_failed", `Firecrawl ${path} request failed: ${String(error)}`, {
        cause: error,
      });
    }
    let json: T | null = null;
    try {
      json = (await response.json()) as T;
    } catch {
      json = null;
    }
    return { response, json };
  };
  let response: Response;
  let json: T | null;
  try {
    ({ response, json } = await Promise.race([exchange(), hardDeadline]));
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || !json?.success) {
    throw classifyFailure(response.status, json, response.headers.get("retry-after"));
  }
  return json;
}

export type MapLink = { url: string; title: string | null; description: string | null };

/** Lists a site's pages (1 credit). Used to find relevant pages the homepage doesn't link to. */
export async function mapSite(
  options: { url: string; limit: number; timeoutMs: number; signal?: AbortSignal },
  deps: FirecrawlDeps = {},
): Promise<MapLink[]> {
  const apiKey = deps.apiKey ?? getFirecrawlApiKey();
  const json = await firecrawlPost<{ success?: boolean; links?: unknown[] }>(
    "map",
    { url: options.url, limit: options.limit, sitemap: "include", includeSubdomains: true, ignoreQueryParameters: true, timeout: options.timeoutMs },
    options.timeoutMs + 5_000,
    options.signal,
    { apiKey, fetchImpl: deps.fetch ?? fetch },
  );
  return (json.links ?? []).flatMap((link): MapLink[] => {
    if (typeof link === "string") return [{ url: link, title: null, description: null }];
    if (!link || typeof link !== "object") return [];
    const record = link as Record<string, unknown>;
    if (typeof record.url !== "string") return [];
    return [
      {
        url: record.url,
        title: typeof record.title === "string" ? record.title.slice(0, 300) : null,
        description: typeof record.description === "string" ? record.description.slice(0, 500) : null,
      },
    ];
  });
}

export type SearchResult = { url: string; title: string; description: string; position: number };

/** Web search (2 credits per 10 results). Results are untrusted third-party text. */
export async function searchWeb(
  options: {
    query: string;
    limit: number;
    excludeDomains?: string[];
    /** Time filter, e.g. "qdr:y" for the past year (Firecrawl `tbs`). */
    tbs?: string;
    timeoutMs: number;
    signal?: AbortSignal;
  },
  deps: FirecrawlDeps = {},
): Promise<SearchResult[]> {
  const apiKey = deps.apiKey ?? getFirecrawlApiKey();
  const body: Record<string, unknown> = {
    query: options.query.slice(0, 400),
    limit: options.limit,
    sources: ["web"],
    timeout: options.timeoutMs,
    ignoreInvalidURLs: true,
  };
  if (options.excludeDomains?.length) body.excludeDomains = options.excludeDomains.slice(0, 30);
  if (options.tbs && /^(?:qdr:[hdwmy]|sbd:1)$/.test(options.tbs)) body.tbs = options.tbs;
  const json = await firecrawlPost<{ success?: boolean; data?: { web?: unknown[] } | unknown[] }>(
    "search",
    body,
    options.timeoutMs + 5_000,
    options.signal,
    { apiKey, fetchImpl: deps.fetch ?? fetch },
  );
  const web = Array.isArray(json.data) ? json.data : (json.data?.web ?? []);
  return web.flatMap((entry, index): SearchResult[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.url !== "string" || !/^https?:\/\//i.test(record.url)) return [];
    return [
      {
        url: record.url,
        title: typeof record.title === "string" ? record.title.slice(0, 300) : "",
        description: typeof record.description === "string" ? record.description.slice(0, 600) : "",
        position: index + 1,
      },
    ];
  });
}

function classifyFailure(status: number, json: { error?: string; code?: string } | null, retryAfter: string | null): AppError {
  const code = json?.code ?? "";
  const detail = `Firecrawl ${status} ${code} ${json?.error ?? ""}`.trim();
  if (status === 401 || status === 403) return new AppError("config_missing", `Firecrawl rejected the API key: ${detail}`);
  if (status === 402) return new AppError("budget_exceeded", detail);
  if (status === 429) {
    return new AppError("provider_busy", detail, { retryAfterSeconds: Number.parseInt(retryAfter ?? "", 10) || undefined });
  }
  if (code === "SCRAPE_DNS_RESOLUTION_ERROR") return new AppError("dns_not_found", detail);
  if (status === 408 || code === "SCRAPE_TIMEOUT") return new AppError("unreachable", detail);
  if (code === "SCRAPE_SSL_ERROR" || code === "SCRAPE_SITE_ERROR" || code === "SCRAPE_ALL_ENGINES_FAILED") {
    return new AppError("unreachable", detail);
  }
  return new AppError("extraction_failed", detail);
}
