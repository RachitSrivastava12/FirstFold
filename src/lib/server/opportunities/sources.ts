import { createHash } from "node:crypto";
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
};

/** Excluded from Firecrawl web search requests (the API takes up to 30). */
export const WEB_SEARCH_EXCLUDES = Object.keys(BLOCKED_SOURCES).slice(0, 28);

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
