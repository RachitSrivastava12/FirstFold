import { createHash } from "node:crypto";
import { request as httpsRequest } from "node:https";
import type { ProfileKind, ResearchTrack, SearchAngle, SourceProvider, SourceType } from "@/lib/intelligence/opportunities";
import { registrableDomain } from "@/lib/server/extraction/discovery";

/**
 * One public source found by any provider, normalised.
 *
 * Structured sources (Hacker News comments, GitHub issues) arrive with the
 * author's own text in `body`, so the quote can be checked against exactly
 * what that author wrote. `context` (for example the thread title) is shown
 * to the model as someone else's words and is never a valid quote location.
 * Web pages arrive without a body and are read in the `read` step.
 */
export type FoundSource = {
  key: string;
  provider: SourceProvider;
  url: string;
  title: string | null;
  snippet: string;
  sourceType: SourceType;
  /** Public handle, only from structured provider metadata. */
  author: string | null;
  /** ISO date from provider metadata. Null when unknown. */
  publishedAt: string | null;
  /** The author's own text (structured sources), or the page text after reading. */
  body: string | null;
  /** Text around the source written by others (e.g. thread title). Not quotable. */
  context: string | null;
  /** The track, angle and query that first surfaced it. */
  track: ResearchTrack;
  angle: SearchAngle;
  query: string;
  segment: string | null;
  /** How many queries surfaced it. */
  hits: number;
  /** Provider-specific facts used by qualification. */
  meta: {
    state?: "open" | "closed";
    repository?: string;
    threadTitle?: string;
    points?: number;
    comments?: number;
    /** GitHub: reactions on the issue, and how the author relates to the repository. */
    reactions?: number;
    authorAssociation?: string;
    /** GitHub: set once the repository itself has been looked up. */
    repo?: { stars: number; checked: true };
    pageDomain?: string;
    /** A search-engine redirect whose destination can't be read from the URL. */
    opaque?: boolean;
    /** The site's own name (og:site_name), after reading. */
    siteName?: string;
    /** A contact route the site itself publishes, after reading. */
    contactRoute?: { kind: "contact_page" | "role_email"; value: string };
    /** Profiles the prospect publishes: on their own site, their own platform page, or their own HN "about". */
    profiles?: Array<{ kind: ProfileKind; url: string; via: "own_site" | "source_page" | "provider_api" }>;
    /** The organisation's own team, about or leadership page, linked from the page read. */
    teamPage?: string;
    /** Decision-makers that page names, each verified against its text. */
    teamPeople?: Array<{ name: string; role: string | null; sourceUrl: string; quote: string }>;
  };
};

export const sourceKey = (canonicalUrl: string) => createHash("sha256").update(canonicalUrl).digest("hex").slice(0, 24);

const TRACKING_PARAMS = /^(?:utm_\w+|ref|ref_src|source|fbclid|gclid|mc_cid|mc_eid|igshid|si)$/i;

/** Lower-cases the host, drops fragments, tracking parameters, default ports and trailing slashes. */
export function canonicalUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/^http:\/\//, "https://");
}

/* ----------------------------------------------------------------------------
 * Source policy
 * ------------------------------------------------------------------------- */

/**
 * Domains we don't collect from, and why. Reviewed 2026-12-12; when unsure,
 * we exclude. Social networks and private or login-gated communities are
 * out of scope by product decision regardless of technical access.
 */
export const BLOCKED_SOURCES: Record<string, string> = {
  "reddit.com": "Reddit scraping is out of scope (platform terms).",
  "linkedin.com": "LinkedIn scraping is prohibited by its terms.",
  "facebook.com": "Social network; out of scope.",
  "instagram.com": "Social network; out of scope.",
  "x.com": "Social network; out of scope.",
  "twitter.com": "Social network; out of scope.",
  "tiktok.com": "Social network; out of scope.",
  "threads.net": "Social network; out of scope.",
  "discord.com": "Private community.",
  "discord.gg": "Private community.",
  "slack.com": "Private community.",
  "quora.com": "Terms restrict automated collection.",
  "stackoverflow.com": "Use the Stack Exchange API instead of scraping (not implemented).",
  "stackexchange.com": "Use the Stack Exchange API instead of scraping (not implemented).",
  "glassdoor.com": "Terms restrict automated collection.",
  "g2.com": "Review site; terms restrict automated collection.",
  "capterra.com": "Review site; terms restrict automated collection.",
  "trustradius.com": "Review site; terms restrict automated collection.",
  "trustpilot.com": "Review site; terms restrict automated collection.",
  "producthunt.com": "Its API terms forbid commercial use without permission.",
  "indiehackers.com": "Terms not verified; excluded until they are.",
  "indeed.com": "Terms restrict automated collection.",
  "zoominfo.com": "Contact-data broker.",
  "apollo.io": "Contact-data broker.",
  "rocketreach.co": "Contact-data broker.",
  "facebook.net": "Social network; out of scope.",
  // Structured providers are read through their APIs, never scraped.
  "news.ycombinator.com": "Read through the Hacker News search API instead.",
  "github.com": "Read through the GitHub API instead.",
  // Copies of other platforms: the same terms apply to the copy.
  "sentinel-team.org": "A copy of Reddit content; Reddit is out of scope (platform terms).",
  "betterhackernews.com": "A Hacker News mirror; read through the Hacker News API instead.",
  "hackerneue.com": "A Hacker News mirror; read through the Hacker News API instead.",
};

/** Excluded from Firecrawl web search requests (the API takes up to 30). */
export const WEB_SEARCH_EXCLUDES = Object.keys(BLOCKED_SOURCES).slice(0, 28);
/** Exa takes a longer exclude list. */
export const EXA_SEARCH_EXCLUDES = Object.keys(BLOCKED_SOURCES);

export function blockedReason(url: string): string | null {
  try {
    const domain = registrableDomain(new URL(url).hostname);
    return BLOCKED_SOURCES[domain] ?? null;
  } catch {
    return "Invalid URL.";
  }
}

/** Hiring threads match almost any keyword and are never demand for a product. */
export const HIRING_THREAD = /\b(?:who(?:'s| is) hiring|who wants to be hired|seeking (?:freelancer|work)|freelancer\?|we(?:'re| are) hiring|job (?:board|opening|posting))\b/i;

/** Strips HTML from provider text (HN comments are HTML). Output is plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(?:br|\/p|p|\/div|\/li|\/pre)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, "/")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Merges sources found by several queries. Returns the kept list and how many were duplicates. */
export function dedupeSources(sources: FoundSource[]): { sources: FoundSource[]; duplicates: number } {
  const byKey = new Map<string, FoundSource>();
  let duplicates = 0;
  for (const source of sources) {
    const existing = byKey.get(source.key);
    if (existing) {
      existing.hits += 1;
      duplicates += 1;
      continue;
    }
    byKey.set(source.key, { ...source });
  }
  return { sources: [...byKey.values()], duplicates };
}

/**
 * Search engines sometimes return their own redirect links instead of the
 * destination. A redirect with a readable target is unwrapped; one whose
 * target is encoded (google.com/goto?url=<opaque>) is flagged, so it's
 * rejected without spending a read on it.
 */
export function unwrapRedirect(raw: string): { url: string; opaque: boolean } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { url: raw, opaque: false };
  }
  const host = url.hostname.replace(/^www\./, "");
  const isRedirector = /^(?:google\.[a-z.]+|bing\.com|duckduckgo\.com)$/.test(host) && /^\/(?:url|goto|l\/?|ck\/a|link)$/.test(url.pathname.replace(/\/$/, "") || "/");
  if (!isRedirector) return { url: raw, opaque: false };
  for (const key of ["q", "url", "u", "uddg"]) {
    const target = url.searchParams.get(key);
    if (target && /^https?:\/\//i.test(target)) return { url: target, opaque: false };
  }
  return { url: raw, opaque: true };
}

/** Providers that return only a URL and title: the page itself must be read before anything is quoted. */
export function needsPageRead(provider: FoundSource["provider"]): boolean {
  return provider === "firecrawl_web" || provider === "exa";
}

const GOOGLE_REDIRECT_HOST = /^(?:www\.)?google\.[a-z.]+$/;

/** One hop: the status and Location of a GET, never following it and never reading a body. */
export type RedirectHop = (url: string, timeoutMs: number) => Promise<{ status: number; location: string | null }>;

/**
 * A raw HTTPS request rather than fetch: the framework's patched fetch was seen
 * to follow redirects despite redirect "manual" (live benchmark, 2026-12-13),
 * which would load the destination. This reads the status line and headers,
 * then closes the connection.
 */
const httpsHop: RedirectHop = (url, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: "GET", headers: { "User-Agent": "Mozilla/5.0 (compatible; FirstFold research)", Accept: "text/html" }, timeout: timeoutMs }, (res) => {
      const location = res.headers.location ?? null;
      resolve({ status: res.statusCode ?? 0, location: Array.isArray(location) ? location[0] : location });
      res.destroy();
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });

/**
 * Resolves an opaque google.com/goto link to its destination by asking Google
 * for the redirect, never loading the destination: at most `maxHops`
 * requests, each with a short deadline, and only to Google's own redirect
 * endpoints. The Location must be an http(s) URL outside Google; the caller
 * still runs every safety check before reading it. Returns null when it can't
 * be resolved; the link then stays opaque.
 */
export async function resolveGoogleRedirect(raw: string, deps: { hop?: RedirectHop; fetch?: typeof fetch; timeoutMs?: number; maxHops?: number } = {}): Promise<string | null> {
  let current: URL;
  try {
    current = new URL(raw);
  } catch {
    return null;
  }
  // Tests may inject fetch; production uses the raw hop.
  const hop: RedirectHop = deps.hop ?? (deps.fetch
    ? async (url, timeoutMs) => {
      const response = await deps.fetch!(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status, location: response.headers.get("location") };
    }
    : httpsHop);
  for (let index = 0; index < (deps.maxHops ?? 2); index += 1) {
    if (current.protocol !== "https:" || !GOOGLE_REDIRECT_HOST.test(current.hostname) || !/^\/(?:goto|url)\/?$/.test(current.pathname)) return null;
    let answer: { status: number; location: string | null };
    try {
      answer = await hop(current.href, deps.timeoutMs ?? 4_000);
    } catch {
      return null;
    }
    if (answer.status < 300 || answer.status >= 400 || !answer.location) return null;
    let next: URL;
    try {
      next = new URL(answer.location, current);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(next.protocol) || next.username || next.password) return null;
    // Google bounces google.com to www.google.com first; anything else on Google is not a destination.
    if (GOOGLE_REDIRECT_HOST.test(next.hostname)) {
      current = next;
      continue;
    }
    return canonicalUrl(next.href);
  }
  return null;
}
