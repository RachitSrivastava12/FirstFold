import type { ResearchTrack, SearchAngle, SourceType } from "@/lib/intelligence/opportunities";
import { AppError } from "@/lib/server/app-error";
import { registrableDomain } from "@/lib/server/extraction/discovery";
import { searchWeb } from "@/lib/server/extraction/firecrawl";
import { getExaApiKey, getGithubToken } from "@/lib/server/env";
import { canonicalUrl, EXA_SEARCH_EXCLUDES, htmlToText, resolveGoogleRedirect, sourceKey, unwrapRedirect, WEB_SEARCH_EXCLUDES, type FoundSource } from "@/lib/server/opportunities/sources";

/**
 * Search providers. Each returns normalised sources and never throws raw
 * provider errors: failures become AppErrors the pipeline can classify
 * (provider_busy = rate limited, unreachable = timeout, budget_exceeded).
 *
 * - Hacker News: Algolia's public HN Search API (hn.algolia.com/api/v1).
 *   Free, keyless. Comments carry their author and their own text, so a
 *   quote is checked against exactly what that person wrote.
 * - GitHub: REST search for issues (docs.github.com/en/rest/search).
 *   10 requests/minute unauthenticated, 30 with GITHUB_TOKEN. GitHub's
 *   Acceptable Use Policies forbid using its data for spam or selling
 *   personal information: we keep the public handle only, never emails,
 *   and never suggest unsolicited promotion in issues.
 * - Web: Firecrawl search (2 credits per 10 results). Results have no
 *   author or date; pages are read later.
 * - Exa (optional, EXA_API_KEY): semantic search with a "company" category,
 *   used to find businesses by what they do (customers track). Discovery
 *   only: we take the URL and title, never Exa's text, summaries or
 *   highlights, and read and quote the page ourselves, exactly as for web
 *   results. Exa's Terms of Service (exa.ai/terms, read 2026-12-12) s.4.2(a)
 *   restrict copying, displaying or storing "information ... obtained from
 *   or through, the Services" without written permission; s.1.1 licenses
 *   API use "for the limited purposes set forth in the documentation". We
 *   show no Exa output, and cache result URLs briefly (OPP_EXA_CACHE_SECONDS).
 *   Confirm with Exa before production use.
 */

export type ProviderSearch = {
  query: string;
  track: ResearchTrack;
  angle: SearchAngle;
  segment: string | null;
  limit: number;
  /** Only items created after this time (seconds since epoch). */
  sinceEpochSeconds: number;
  timeoutMs: number;
};

export type ProviderDeps = { fetch?: typeof fetch };

type Partial = Omit<FoundSource, "track" | "angle" | "segment" | "query" | "hits">;

function finish(items: Partial[], search: ProviderSearch): FoundSource[] {
  return items.map((item) => ({ ...item, track: search.track, angle: search.angle, segment: search.segment, query: search.query, hits: 1 }));
}

async function getJson(url: string, init: RequestInit, timeoutMs: number, label: string, fetchImpl: typeof fetch): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AppError(timedOut ? "unreachable" : "extraction_failed", `${label} request failed: ${String(error)}`, { cause: error });
  }
  if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
    const retry = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
    throw new AppError("provider_busy", `${label} rate limited (${response.status})`, { retryAfterSeconds: Number.isFinite(retry) ? retry : undefined });
  }
  if (!response.ok) throw new AppError("extraction_failed", `${label} returned ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new AppError("extraction_failed", `${label} returned invalid JSON`);
  }
}

const str = (value: unknown) => (typeof value === "string" ? value : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

function isoOrNull(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/* ----------------------------------------------------------------------------
 * Hacker News
 * ------------------------------------------------------------------------- */

export async function searchHackerNews(search: ProviderSearch, deps: ProviderDeps = {}): Promise<FoundSource[]> {
  const params = new URLSearchParams({
    query: search.query.slice(0, 200),
    tags: "(story,comment)",
    numericFilters: `created_at_i>${Math.floor(search.sinceEpochSeconds)}`,
    hitsPerPage: String(Math.min(search.limit, 20)),
  });
  const json = await getJson(`https://hn.algolia.com/api/v1/search?${params}`, { headers: { Accept: "application/json" } }, search.timeoutMs, "Hacker News search", deps.fetch ?? fetch);
  return finish(normaliseHackerNews(json), search);
}

export function normaliseHackerNews(json: unknown): Partial[] {
  const hits = json && typeof json === "object" && Array.isArray((json as { hits?: unknown }).hits) ? (json as { hits: unknown[] }).hits : [];
  return hits.flatMap((hit): Partial[] => {
    if (!hit || typeof hit !== "object") return [];
    const record = hit as Record<string, unknown>;
    const id = str(record.objectID);
    const author = str(record.author);
    if (!id || !/^\d+$/.test(id) || !author) return [];
    const tags = Array.isArray(record._tags) ? record._tags.filter((tag): tag is string => typeof tag === "string") : [];
    const isComment = tags.includes("comment");
    const url = `https://news.ycombinator.com/item?id=${id}`;
    const title = isComment ? null : str(record.title);
    const threadTitle = str(record.story_title) ?? title ?? undefined;
    const text = isComment ? htmlToText(str(record.comment_text) ?? "") : [title, htmlToText(str(record.story_text) ?? "")].filter(Boolean).join("\n\n");
    if (!text.trim()) return [];
    return [
      {
        key: sourceKey(url),
        provider: "hackernews",
        url,
        title: isComment ? (threadTitle ? `Comment on: ${threadTitle}` : "Hacker News comment") : title,
        snippet: text.slice(0, 300),
        sourceType: (isComment ? "forum_comment" : "forum_post") satisfies SourceType,
        author,
        publishedAt: isoOrNull(record.created_at),
        body: text.slice(0, 6_000),
        context: isComment && threadTitle ? `Thread title (written by someone else): ${threadTitle}` : null,
        meta: { threadTitle, points: num(record.points), comments: num(record.num_comments) },
      },
    ];
  });
}

/* ----------------------------------------------------------------------------
 * GitHub issues
 * ------------------------------------------------------------------------- */

export async function searchGithubIssues(search: ProviderSearch, deps: ProviderDeps = {}): Promise<FoundSource[]> {
  const since = new Date(search.sinceEpochSeconds * 1000).toISOString().slice(0, 10);
  // Keep the free-text part under GitHub's 256-character limit.
  const q = `${search.query.slice(0, 200)} is:issue created:>${since}`;
  const params = new URLSearchParams({ q, per_page: String(Math.min(search.limit, 30)) });
  const token = getGithubToken();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "FirstFold-research",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const json = await getJson(`https://api.github.com/search/issues?${params}`, { headers }, search.timeoutMs, "GitHub search", deps.fetch ?? fetch);
  return finish(normaliseGithubIssues(json), search);
}

export function normaliseGithubIssues(json: unknown): Partial[] {
  const items = json && typeof json === "object" && Array.isArray((json as { items?: unknown }).items) ? (json as { items: unknown[] }).items : [];
  return items.flatMap((item): Partial[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (record.pull_request) return [];
    const user = record.user && typeof record.user === "object" ? (record.user as Record<string, unknown>) : null;
    const login = str(user?.login);
    if (!login || user?.type === "Bot" || /\[bot\]$/i.test(login)) return [];
    const htmlUrl = str(record.html_url);
    const url = htmlUrl ? canonicalUrl(htmlUrl) : null;
    if (!url || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/.test(url)) return [];
    const repository = url.split("/").slice(3, 5).join("/");
    const title = str(record.title) ?? "";
    const body = (str(record.body) ?? "").replace(/<!--[\s\S]*?-->/g, "").trim();
    return [
      {
        key: sourceKey(url),
        provider: "github",
        url,
        title: title.slice(0, 300) || null,
        snippet: body.slice(0, 300),
        sourceType: "issue",
        author: login,
        publishedAt: isoOrNull(record.created_at),
        // Title and body are both written by the issue author.
        body: `${title}\n\n${body}`.slice(0, 6_000),
        context: `Repository: ${repository}`,
        meta: {
          state: record.state === "closed" ? "closed" : "open",
          repository,
          comments: num(record.comments),
          reactions: num((record.reactions as { total_count?: unknown } | undefined)?.total_count),
          authorAssociation: str(record.author_association) ?? undefined,
        },
      },
    ];
  });
}

/* ----------------------------------------------------------------------------
 * GitHub repositories (developer-tool prospects)
 * ------------------------------------------------------------------------- */

/**
 * Engineering teams show what they build in their organisation's public
 * repositories. For developer tools, an organisation that maintains an
 * active repository running the workflow (an AI agent with many tools, an
 * email-sending service) is a plausible buyer, identified by the GitHub
 * organisation itself. Only organisation-owned, active, non-fork,
 * non-template repositories with some adoption are kept, one per
 * organisation. The description is the organisation's own words.
 */
export async function searchGithubRepos(search: ProviderSearch, deps: ProviderDeps & { now?: number } = {}): Promise<FoundSource[]> {
  const pushed = new Date((deps.now ?? Date.now()) - 180 * 86_400_000).toISOString().slice(0, 10);
  const q = `${search.query.slice(0, 180)} pushed:>${pushed} stars:>=10 fork:false archived:false`;
  const params = new URLSearchParams({ q, sort: "stars", order: "desc", per_page: String(Math.min(search.limit * 2, 30)) });
  const token = getGithubToken();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "FirstFold-research" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const json = await getJson(`https://api.github.com/search/repositories?${params}`, { headers }, search.timeoutMs, "GitHub repository search", deps.fetch ?? fetch);
  return finish(normaliseGithubRepos(json).slice(0, search.limit), search);
}

export function normaliseGithubRepos(json: unknown): Partial[] {
  const items = json && typeof json === "object" && Array.isArray((json as { items?: unknown }).items) ? (json as { items: unknown[] }).items : [];
  const owners = new Set<string>();
  return items.flatMap((item): Partial[] => {
    if (!item || typeof item !== "object") return [];
    const repo = item as Record<string, unknown>;
    const owner = repo.owner && typeof repo.owner === "object" ? (repo.owner as Record<string, unknown>) : null;
    const login = str(owner?.login);
    const fullName = str(repo.full_name);
    const description = (str(repo.description) ?? "").replace(/\s+/g, " ").trim();
    if (!login || !fullName || owner?.type !== "Organization") return [];
    if (repo.fork === true || repo.archived === true || repo.is_template === true || description.length < 20) return [];
    if (EXERCISE_REPO.test(`${str(repo.name) ?? ""} ${description}`.replace(/[-_]/g, " "))) return [];
    if (owners.has(login.toLowerCase())) return [];
    owners.add(login.toLowerCase());
    const url = canonicalUrl(`https://github.com/${fullName}`);
    if (!url) return [];
    const homepage = str(repo.homepage);
    const topics = Array.isArray(repo.topics) ? repo.topics.filter((topic): topic is string => typeof topic === "string").slice(0, 8) : [];
    return [
      {
        key: sourceKey(url),
        provider: "github",
        url,
        title: `${fullName}: ${description}`.slice(0, 300),
        snippet: description.slice(0, 300),
        sourceType: "repository",
        author: login,
        publishedAt: isoOrNull(repo.pushed_at),
        // Only the description is quotable: it is the organisation's own words.
        body: `${fullName}\n\n${description}`.slice(0, 2_000),
        context: topics.length ? `Repository topics: ${topics.join(", ")}` : null,
        meta: {
          repository: fullName,
          repo: { stars: num(repo.stargazers_count) ?? 0, checked: true },
          ...(homepage && /^https:\/\//i.test(homepage) ? { profiles: [{ kind: "website" as const, url: homepage.slice(0, 300), via: "provider_api" as const }] } : {}),
        },
      },
    ];
  });
}

/* ----------------------------------------------------------------------------
 * Web (Firecrawl)
 * ------------------------------------------------------------------------- */

const FORUM_PATH = /\/(?:t|topic|topics|thread|threads|discussions?|forum|forums|community|questions?|posts?|comments?)\//i;

export async function searchWebSources(
  search: ProviderSearch & { tbs?: string; excludeDomains: string[] },
  deps: { searchWeb?: typeof searchWeb; resolveRedirect?: (url: string) => Promise<string | null> } = {},
): Promise<FoundSource[]> {
  const raw = await (deps.searchWeb ?? searchWeb)({
    query: search.query,
    limit: search.limit,
    tbs: search.tbs,
    excludeDomains: [...new Set([...search.excludeDomains, ...WEB_SEARCH_EXCLUDES])].slice(0, 30),
    timeoutMs: search.timeoutMs,
  });
  // Opaque google.com/goto links are resolved by asking Google for the redirect (never loading the target).
  const resolve = deps.resolveRedirect ?? ((url: string) => resolveGoogleRedirect(url));
  const results = await Promise.all(raw.map(async (result) => {
    if (!unwrapRedirect(result.url).opaque) return result;
    const target = await resolve(result.url).catch(() => null);
    return target ? { ...result, url: target } : result;
  }));
  return finish(
    results.flatMap((result): Partial[] => {
      const unwrapped = unwrapRedirect(result.url);
      const url = canonicalUrl(unwrapped.url);
      if (!url) return [];
      let pageDomain: string;
      try {
        pageDomain = registrableDomain(new URL(url).hostname);
      } catch {
        return [];
      }
      return [
        {
          key: sourceKey(url),
          provider: "firecrawl_web",
          url,
          title: result.title || null,
          snippet: result.description,
          sourceType: FORUM_PATH.test(new URL(url).pathname) ? "forum_post" : "web_page",
          author: null,
          publishedAt: null,
          body: null,
          context: null,
          meta: unwrapped.opaque ? { pageDomain, opaque: true } : { pageDomain },
        },
      ];
    }),
    search,
  );
}

/* ----------------------------------------------------------------------------
 * Exa (optional)
 * ------------------------------------------------------------------------- */

export const EXA_SEARCH_URL = "https://api.exa.ai/search";

/**
 * One Exa search. POST /search with x-api-key (docs.exa.ai/reference/search).
 * category "company" returns company homepages and "personal site" returns
 * individuals' own sites (both documented at docs.exa.ai/reference/search,
 * read 2026-12-13); "company" rejects date filters, so none are sent. No contents are requested: base price, and nothing of
 * Exa's own text reaches the founder.
 */
export async function searchExa(
  search: ProviderSearch & { excludeDomains: string[]; category?: "company" | "personal site"; includeDomains?: string[] },
  deps: ProviderDeps & { apiKey?: string } = {},
): Promise<FoundSource[]> {
  const apiKey = deps.apiKey ?? getExaApiKey();
  if (!apiKey) throw new AppError("config_missing", "EXA_API_KEY is not set");
  const body = {
    query: search.query,
    type: "auto",
    ...(search.category ? { category: search.category } : {}),
    // Up to 10 results cost the base price.
    numResults: Math.max(1, Math.min(10, search.limit)),
    // Exa takes either a domain allow-list or a block-list, not both.
    ...(search.includeDomains?.length
      ? { includeDomains: search.includeDomains.slice(0, 20) }
      : { excludeDomains: [...new Set([...search.excludeDomains, ...EXA_SEARCH_EXCLUDES])].slice(0, 100) }),
  };
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(EXA_SEARCH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "x-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(search.timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    // Never include the request (it carries the key) in the error.
    throw new AppError(timedOut ? "unreachable" : "extraction_failed", `Exa search request failed (${timedOut ? "timeout" : "network"})`);
  }
  if (response.status === 401 || response.status === 403) throw new AppError("config_missing", `Exa rejected the API key (${response.status})`);
  if (response.status === 402) throw new AppError("budget_exceeded", "Exa credits are exhausted (402)");
  if (response.status === 429) {
    const retry = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
    throw new AppError("provider_busy", "Exa search rate limited (429)", { retryAfterSeconds: Number.isFinite(retry) ? retry : undefined });
  }
  if (!response.ok) throw new AppError("extraction_failed", `Exa search returned ${response.status}`);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new AppError("extraction_failed", "Exa search returned invalid JSON");
  }
  return finish(normaliseExa(json), search);
}

/**
 * Where individuals publish under their own name. For products bought by
 * individuals, Exa's customer searches are limited to these hosts so they
 * find people's own posts instead of vendor pages.
 */
export const PUBLISHING_DOMAINS = ["substack.com", "medium.com", "mirror.xyz", "paragraph.xyz", "hashnode.dev", "dev.to", "beehiiv.com", "ghost.io", "wordpress.com", "blogspot.com"];

/** Exa results to sources: URL and title only. Dates and authors are left to the page itself. */
export function normaliseExa(json: unknown): Partial[] {
  const results = json && typeof json === "object" && Array.isArray((json as { results?: unknown }).results) ? ((json as { results: unknown[] }).results) : [];
  return results.flatMap((entry): Partial[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const url = canonicalUrl(str(record.url) ?? "");
    if (!url) return [];
    let pageDomain: string;
    try {
      pageDomain = registrableDomain(new URL(url).hostname);
    } catch {
      return [];
    }
    // Exa's own directory pages are Exa content, not the company's: never read or quoted.
    // (Excluding exa.ai in the request instead makes company searches return nothing.)
    if (pageDomain === "exa.ai") return [];
    return [
      {
        key: sourceKey(url),
        provider: "exa",
        url,
        title: str(record.title)?.slice(0, 300) || null,
        snippet: "",
        sourceType: FORUM_PATH.test(new URL(url).pathname) ? "forum_post" : "web_page",
        author: null,
        publishedAt: null,
        body: null,
        context: null,
        meta: { pageDomain },
      },
    ];
  });
}

/* ----------------------------------------------------------------------------
 * GitHub repository quality (for integration openings)
 * ------------------------------------------------------------------------- */

export type RepoQuality = { ok: true; stars: number } | { ok: false; stars: number; reason: string };

/** Exercises, course work, starters and samples: someone practising, not a project with users. */
const EXERCISE_REPO = /\b(?:exercise|exercises|tutorial|course|courses|homework|assignment|bootcamp|practice|learning|kata|sample|samples|starter|boilerplate|playground|sandbox|test-?repo)\b/i;

/** Looks up a repository (one free GitHub request) and judges whether an integration there reaches anyone. */
export async function checkGithubRepo(repository: string, now: number, deps: ProviderDeps & { timeoutMs?: number } = {}): Promise<RepoQuality> {
  const token = getGithubToken();
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const json = await getJson(`https://api.github.com/repos/${repository}`, { headers }, deps.timeoutMs ?? 8_000, "GitHub repository", deps.fetch ?? fetch);
  return judgeRepo(json, now);
}

export function judgeRepo(json: unknown, now: number): RepoQuality {
  const repo = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const stars = num(repo.stargazers_count) ?? 0;
  const template = repo.template_repository && typeof repo.template_repository === "object" ? str((repo.template_repository as Record<string, unknown>).full_name) : null;
  const words = `${str(repo.name) ?? ""} ${str(repo.description) ?? ""}`.replace(/[-_]/g, " ");
  const pushed = Date.parse(str(repo.pushed_at) ?? "");
  if (repo.archived === true) return { ok: false, stars, reason: "The repository is archived." };
  if (repo.is_template === true) return { ok: false, stars, reason: "The repository is a template." };
  if (template) return { ok: false, stars, reason: `Created from the template ${template.slice(0, 80)}.` };
  if (EXERCISE_REPO.test(words)) return { ok: false, stars, reason: "An exercise, sample or starter repository." };
  if (Number.isFinite(pushed) && now - pushed > 365 * 86_400_000) return { ok: false, stars, reason: "No commits in over a year." };
  // Forks and young projects can have real users and concrete integration
  // requests. Activity and the issue's substance matter more than stars.
  return { ok: true, stars };
}


/* ----------------------------------------------------------------------------
 * Hacker News user profiles (official Firebase API, free, keyless)
 * ------------------------------------------------------------------------- */

/**
 * The "about" text a Hacker News user wrote on their own profile
 * (github.com/HackerNews/API). Only links the person published there are
 * used; nothing else about them is looked up.
 */
export async function fetchHnAbout(username: string, deps: ProviderDeps & { timeoutMs?: number } = {}): Promise<string> {
  if (!/^[\w-]{2,15}$/.test(username)) return "";
  const json = await getJson(`https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(username)}.json`, { headers: { Accept: "application/json" } }, deps.timeoutMs ?? 6_000, "Hacker News user", deps.fetch ?? fetch);
  const about = json && typeof json === "object" ? (json as Record<string, unknown>).about : null;
  return typeof about === "string" ? about.slice(0, 4_000) : "";
}
