import type { ProfileKind } from "@/lib/intelligence/opportunities";
import { registrableDomain } from "@/lib/server/extraction/discovery";

/**
 * Public profile links for a prospect, taken only from places the prospect
 * controls: links on their own website, the profile URL of the post they
 * wrote on a publishing platform, or the "about" text they wrote on their
 * Hacker News profile. Nothing is searched for, guessed or enriched, and no
 * profile page is ever fetched (LinkedIn and X are never read; a link the
 * person publishes themselves is only shown).
 */

export type FoundProfile = { kind: ProfileKind; url: string };

/** Hosts where many people publish: the page's own links belong to the platform, not the author. */
const PLATFORM_AUTHOR: Array<{ host: RegExp; kind: ProfileKind; author: (url: URL) => string | null }> = [
  { host: /^([a-z0-9-]+)\.substack\.com$/i, kind: "substack", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^(?:www\.)?medium\.com$/i, kind: "other", author: (url) => (/^\/@[\w.-]+/.exec(url.pathname) ? `https://medium.com${/^\/@[\w.-]+/.exec(url.pathname)![0]}` : null) },
  { host: /^([a-z0-9-]+)\.medium\.com$/i, kind: "other", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^(?:www\.)?dev\.to$/i, kind: "other", author: (url) => (/^\/[\w-]+(?=\/)/.exec(url.pathname) ? `https://dev.to${/^\/[\w-]+(?=\/)/.exec(url.pathname)![0]}` : null) },
  { host: /^([a-z0-9-]+)\.hashnode\.dev$/i, kind: "other", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^([a-z0-9-]+)\.(?:wordpress|blogspot|ghost)\.(?:com|io)$/i, kind: "website", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^([a-z0-9-]+)\.beehiiv\.com$/i, kind: "other", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^([a-z0-9-]+)\.mirror\.xyz$/i, kind: "other", author: (url) => `https://${url.hostname.toLowerCase()}/` },
  { host: /^(?:www\.)?mirror\.xyz$/i, kind: "other", author: (url) => (/^\/[\w.-]+\.eth\b/.exec(url.pathname) ? `https://mirror.xyz${/^\/[\w.-]+\.eth\b/.exec(url.pathname)![0]}` : null) },
  { host: /^(?:www\.)?paragraph\.(?:xyz|com)$/i, kind: "other", author: (url) => (/^\/@[\w.-]+/.exec(url.pathname) ? `https://${url.hostname.toLowerCase()}${/^\/@[\w.-]+/.exec(url.pathname)![0]}` : null) },
];

/** The author's own page on a publishing platform, when the URL shows it; null on a site of their own. */
export function platformAuthor(pageUrl: string): FoundProfile | null {
  try {
    const url = new URL(pageUrl);
    for (const platform of PLATFORM_AUTHOR) {
      if (!platform.host.test(url.hostname)) continue;
      const author = platform.author(url);
      return author ? { kind: platform.kind, url: author } : null;
    }
  } catch {
    // Not a URL.
  }
  return null;
}

/** True for multi-author publishing hosts, where the site's links aren't the author's. */
export function isPublishingPlatform(pageUrl: string): boolean {
  try {
    const host = new URL(pageUrl).hostname;
    return PLATFORM_AUTHOR.some((platform) => platform.host.test(host));
  } catch {
    return false;
  }
}

/**
 * Who a page belongs to, for one-result-per-prospect: the author on a
 * publishing platform (two Substack writers are two people), otherwise the
 * registrable domain.
 */
export function ownerKey(pageUrl: string): string | null {
  const author = platformAuthor(pageUrl);
  if (author) return author.url.replace(/^https:\/\//, "").replace(/\/$/, "");
  try {
    return registrableDomain(new URL(pageUrl).hostname);
  } catch {
    return null;
  }
}

const SHARE = /\/(?:share|sharer|intent|shareArticle|home\?status|hashtag|search|login|signup|explore|i\/|status\/)/i;

/** Classifies one outbound link as a public profile, or null for anything else (posts, share buttons, search). */
export function classifyProfile(raw: string): FoundProfile | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\.|^mobile\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  if (SHARE.test(url.pathname)) return null;
  const segments = path.split("/").filter(Boolean);
  const clean = (base: string) => ({ url: `${base}`.replace(/\/+$/, "") });
  if (host === "x.com" || host === "twitter.com") {
    if (segments.length !== 1 || !/^[A-Za-z0-9_]{1,15}$/.test(segments[0])) return null;
    return { kind: "x", ...clean(`https://x.com/${segments[0]}`) };
  }
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    if (segments.length !== 2 || !/^(?:in|company)$/.test(segments[0]) || !/^[\w%-]{2,100}$/.test(segments[1])) return null;
    return { kind: "linkedin", ...clean(`https://www.linkedin.com/${segments[0]}/${segments[1]}`) };
  }
  if (host === "github.com") {
    if (segments.length !== 1 || !/^[A-Za-z0-9-]{1,39}$/.test(segments[0]) || /^(?:features|about|pricing|login|join|sponsors|orgs|topics|marketplace|enterprise)$/i.test(segments[0])) return null;
    return { kind: "github", ...clean(`https://github.com/${segments[0]}`) };
  }
  if (host === "youtube.com") {
    if (!(segments.length === 1 && /^@[\w.-]{2,100}$/.test(segments[0])) && !(segments.length === 2 && /^(?:c|channel|user)$/.test(segments[0]))) return null;
    return { kind: "youtube", ...clean(`https://www.youtube.com/${segments.join("/")}`) };
  }
  if (host === "bsky.app") {
    if (segments.length !== 2 || segments[0] !== "profile") return null;
    return { kind: "bluesky", ...clean(`https://bsky.app/profile/${segments[1]}`) };
  }
  if (host.endsWith(".substack.com") && segments.length === 0) return { kind: "substack", ...clean(`https://${host}`) };
  if (host === "news.ycombinator.com" && path === "/user" && /^[\w-]{2,15}$/.test(url.searchParams.get("id") ?? "")) {
    return { kind: "hackernews", url: `https://news.ycombinator.com/user?id=${url.searchParams.get("id")}` };
  }
  return null;
}

/**
 * Profile links a page's owner publishes. On a publishing platform only the
 * author's platform page counts (the platform's own footer links don't).
 * At most one profile per kind, in page order, up to six.
 */
export function profilesFromPage(pageUrl: string, links: string[]): FoundProfile[] {
  const out: FoundProfile[] = [];
  const author = platformAuthor(pageUrl);
  if (author) out.push(author);
  if (isPublishingPlatform(pageUrl)) return out;
  for (const link of links) {
    let absolute: string;
    try {
      absolute = new URL(link, pageUrl).toString();
    } catch {
      continue;
    }
    const profile = classifyProfile(absolute);
    if (profile && !out.some((item) => item.kind === profile.kind)) out.push(profile);
    if (out.length >= 6) break;
  }
  return out;
}

/** Links a person wrote in their own Hacker News "about" field (HTML from the official API). */
export function profilesFromHnAbout(aboutHtml: string): Array<FoundProfile> {
  const urls = new Set<string>();
  for (const match of aboutHtml.matchAll(/href="([^"]+)"/gi)) urls.add(match[1].replace(/&#x2F;/g, "/").replace(/&amp;/g, "&"));
  const text = aboutHtml.replace(/<[^>]+>/g, " ").replace(/&#x2F;/g, "/").replace(/&amp;/g, "&");
  for (const match of text.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) urls.add(match[0].replace(/[.,;]+$/, ""));
  const out: FoundProfile[] = [];
  for (const raw of urls) {
    const profile = classifyProfile(raw);
    if (profile) {
      if (!out.some((item) => item.kind === profile.kind)) out.push(profile);
      continue;
    }
    // A plain website they list (their own site or blog), never a link shortener.
    try {
      const url = new URL(raw);
      if ((url.protocol === "https:" || url.protocol === "http:") && !/(?:^|\.)(?:bit\.ly|t\.co|goo\.gl|tinyurl\.com)$/i.test(url.hostname) && !out.some((item) => item.kind === "website")) {
        out.push({ kind: "website", url: `https://${url.hostname}${url.pathname.replace(/\/+$/, "")}` });
      }
    } catch {
      // Ignore.
    }
    if (out.length >= 6) break;
  }
  return out.slice(0, 6);
}
