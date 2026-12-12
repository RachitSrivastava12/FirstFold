import { AppError } from "@/lib/server/app-error";
import { getFirecrawlApiKey } from "@/lib/server/env";

/**
 * Minimal Firecrawl v2 client (docs.firecrawl.dev, verified 2026-12-12).
 *
 * POST /v2/scrape returns HTTP 200 with `success: true` even when the target
 * page itself failed, so the page's own `metadata.statusCode` is checked too.
 */

const ENDPOINT = "https://api.firecrawl.dev/v2/scrape";

export type ScrapeOptions = {
  url: string;
  /** Keep navigation, header and footer (useful on the homepage for CTAs). */
  fullPage: boolean;
  screenshot: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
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
  markdown: string;
  links: string[];
  screenshotUrl: string | null;
  warning: string | null;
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
    metadata?: {
      title?: string | string[];
      description?: string | string[];
      language?: string | string[];
      ogSiteName?: string | string[];
      sourceURL?: string;
      url?: string;
      statusCode?: number;
      error?: string | null;
    };
  };
};

export type FirecrawlDeps = { fetch?: typeof fetch; apiKey?: string };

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

  const signals = [AbortSignal.timeout(options.timeoutMs + 5_000)];
  if (options.signal) signals.push(options.signal);

  let response: Response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        url: options.url,
        formats,
        onlyMainContent: !options.fullPage,
        timeout: options.timeoutMs,
        blockAds: true,
        removeBase64Images: true,
        // Reuse a recent cached copy when Firecrawl has one: faster and cheaper.
        maxAge: 6 * 60 * 60 * 1000,
        parsers: [],
      }),
      signal: AbortSignal.any(signals),
      cache: "no-store",
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AppError(timedOut ? "unreachable" : "extraction_failed", `Firecrawl request failed: ${String(error)}`, {
      cause: error,
    });
  }

  let json: FirecrawlResponse | null = null;
  try {
    json = (await response.json()) as FirecrawlResponse;
  } catch {
    json = null;
  }

  if (!response.ok || !json?.success || !json.data) {
    throw classifyFailure(response.status, json, response.headers.get("retry-after"));
  }

  const { data } = json;
  const metadata = data.metadata ?? {};
  return {
    requestedUrl: options.url,
    finalUrl: metadata.url ?? metadata.sourceURL ?? options.url,
    statusCode: typeof metadata.statusCode === "number" ? metadata.statusCode : null,
    title: first(metadata.title),
    description: first(metadata.description),
    language: first(metadata.language),
    ogSiteName: first(metadata.ogSiteName),
    markdown: data.markdown ?? "",
    links: Array.isArray(data.links) ? data.links.filter((link): link is string => typeof link === "string") : [],
    screenshotUrl: typeof data.screenshot === "string" && /^https:\/\//.test(data.screenshot) ? data.screenshot : null,
    warning: data.warning ?? null,
  };
}

function classifyFailure(status: number, json: FirecrawlResponse | null, retryAfter: string | null): AppError {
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
