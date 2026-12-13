/**
 * Which pages of a website to read.
 *
 * Candidates come from the homepage's links (what visitors are pointed to)
 * and from Firecrawl's site map (what exists). Each is classified by its path
 * and title; pages that can't inform a product analysis (legal, login,
 * careers, individual blog posts, other languages) are dropped. Selection is
 * bounded and prioritised: pricing and features first, then use cases,
 * customer stories, integrations, docs, about and FAQ. Pages linked from the
 * homepage beat pages only found in the sitemap, and shallow paths beat deep
 * ones.
 */

export const PAGE_TYPES = [
  "homepage",
  "pricing",
  "features",
  "use_cases",
  "customers",
  "integrations",
  "docs",
  "about",
  "faq",
] as const;
export type PageType = (typeof PAGE_TYPES)[number];
export type SubpageType = Exclude<PageType, "homepage">;

/** Selection order. A type appears twice when a second page of that type is worth reading. */
const PRIORITY: SubpageType[] = ["pricing", "features", "use_cases", "customers", "integrations", "docs", "about", "faq", "use_cases", "features"];

const RULES: Array<{ type: SubpageType; segment: RegExp; title?: RegExp }> = [
  { type: "pricing", segment: /^(?:pricing|plans|prices?|price|plans-and-pricing|pricing-plans)$/ },
  { type: "use_cases", segment: /^(?:use-?cases?|solutions?|industries|industry|for-[a-z0-9-]+|who-its-for|teams|roles|enterprise)$/, title: /\buse cases?\b|\bsolutions? for\b/i },
  { type: "customers", segment: /^(?:customers?|case-stud(?:y|ies)|customer-stories|stories|success-stories|testimonials|showcase|wall-of-love|reviews)$/, title: /\bcase stud|customer stor/i },
  { type: "integrations", segment: /^(?:integrations?|apps|marketplace|connectors?|plugins|extensions|ecosystem)$/ },
  { type: "features", segment: /^(?:features?|product|products|platform|how-it-works|tour|capabilities|overview|why-[a-z0-9-]+|examples?|demo|sample(?:-[a-z0-9-]+)?|walkthrough)$/, title: /\bfeatures\b|\bhow it works\b|\bsee an example\b|\bsample report\b/i },
  { type: "docs", segment: /^(?:docs?|documentation|developers?|api|api-reference|reference|quickstart|getting-started)$/ },
  { type: "about", segment: /^(?:about|about-us|company|our-story|story|mission|team)$/ },
  { type: "faq", segment: /^(?:faqs?|frequently-asked-questions|questions)$/ },
];

/** Never informative for a product analysis, or not public. */
const EXCLUDED_SEGMENT =
  /^(?:login|log-in|signin|sign-in|signup|sign-up|register|auth|account|dashboard|app|admin|logout|cart|checkout|legal|privacy|privacy-policy|terms|tos|terms-of-service|cookies?|cookie-policy|gdpr|dpa|security\.txt|careers?|jobs|press|media|newsroom|status|changelog|release-notes|tag|tags|category|categories|author|authors|search|cdn-cgi|wp-admin|wp-content|feed|rss|sitemap|unsubscribe)$/;

/** Long-form content, valuable later but not for understanding the product. */
const CONTENT_SECTION = /^(?:blog|news|articles?|posts?|guides?|learn|resources|academy|podcast|webinars?|events?|glossary|compare|vs|alternatives?|templates?|tools)$/;

const LOCALE = /^(?:[a-z]{2}(?:[-_][a-z]{2})?)$/i;
const FILE = /\.(?:pdf|png|jpe?g|gif|svg|webp|zip|xml|json|txt|csv|mp4|mp3|ico|css|js)$/i;

/** Hosts that can be part of the same product site. */
const SAME_PRODUCT_SUBDOMAIN = /^(?:www|docs|developers?|help|support|api|learn)$/;

const MULTI_PART_SUFFIX = /^(?:co|com|org|net|ac|gov|edu|ltd|plc|me|nom|sch|or|ne|go)$/;

/**
 * The registrable domain (e.g. "app.acme.co.uk" → "acme.co.uk"). A heuristic
 * without the public suffix list: correct for common TLDs and two-part
 * country suffixes, which is all we need to group pages and companies.
 */
export function registrableDomain(hostname: string): string {
  const labels = hostname.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  const take = tld.length === 2 && MULTI_PART_SUFFIX.test(second) ? 3 : 2;
  return labels.slice(-take).join(".");
}

export type PageCandidate = {
  url: string;
  type: SubpageType;
  /** Linked from the homepage (prominent to visitors), not only in the sitemap. */
  linked: boolean;
  depth: number;
};

/** Classifies one URL relative to the homepage, or null when it isn't worth reading. */
export function classifyUrl(
  raw: string,
  home: URL,
  options: { linked: boolean; title?: string | null; untyped?: boolean } = { linked: false },
): PageCandidate | null {
  let url: URL;
  try {
    url = new URL(raw, home);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port !== "" || url.username || url.password) return null;
  if (url.search || FILE.test(url.pathname)) return null;

  const host = url.hostname.toLowerCase();
  const homeHost = home.hostname.toLowerCase();
  if (registrableDomain(host) !== registrableDomain(homeHost)) return null;
  if (host !== homeHost && host.replace(/^www\./, "") !== homeHost.replace(/^www\./, "")) {
    const sub = host.slice(0, host.length - registrableDomain(host).length - 1);
    if (!SAME_PRODUCT_SUBDOMAIN.test(sub)) return null;
  }

  let segments = url.pathname
    .split("/")
    .map((segment) => decodeURIComponent(segment).toLowerCase())
    .filter(Boolean);
  const homeSegments = home.pathname.split("/").filter(Boolean);
  // Other languages duplicate the default pages.
  if (segments.length > 0 && LOCALE.test(segments[0]) && !(homeSegments[0] && LOCALE.test(homeSegments[0]))) return null;
  if (segments.some((segment) => EXCLUDED_SEGMENT.test(segment))) return null;
  if (segments.length > 0 && CONTENT_SECTION.test(segments[0])) return null;

  const isDocsHost = /^(?:docs|developers?)\./.test(host);
  if (segments.length === 0) {
    if (isDocsHost) return { url: normalise(url), type: "docs", linked: options.linked, depth: 1 };
    return null;
  }
  if (segments.length > 2) return null;
  if (isDocsHost) segments = ["docs", ...segments];

  const [first, second] = segments;
  for (const rule of RULES) {
    if (rule.segment.test(first)) {
      // A second level is useful for individual features, use cases, customers and integrations.
      if (second && !["features", "use_cases", "customers", "integrations", "docs"].includes(rule.type)) return null;
      return { url: normalise(url), type: rule.type, linked: options.linked, depth: segments.length };
    }
  }
  if (!second && options.title) {
    const byTitle = RULES.find((rule) => rule.title?.test(options.title ?? ""));
    if (byTitle) return { url: normalise(url), type: byTitle.type, linked: options.linked, depth: 1 };
  }
  // A product page under a name of the site's own choosing ("/how", "/inside"): read as a features page.
  if (options.untyped && options.linked && !second) return { url: normalise(url), type: "features", linked: true, depth: 1 };
  return null;
}

function normalise(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  if (copy.pathname.length > 1) copy.pathname = copy.pathname.replace(/\/+$/, "");
  return copy.href;
}

export function samePage(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    const key = (url: URL) => `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}`;
    return key(left) === key(right);
  } catch {
    return false;
  }
}

/**
 * Picks at most `budget` pages, one per type in priority order (a second
 * use-case or features page only once every other type had its turn).
 */
export function selectPages(
  homepageUrl: string,
  links: Array<{ url: string; title?: string | null; linked: boolean }>,
  budget: number,
): PageCandidate[] {
  const home = new URL(homepageUrl);
  const byUrl = new Map<string, PageCandidate>();
  for (const link of links) {
    const candidate = classifyUrl(link.url, home, { linked: link.linked, title: link.title });
    if (!candidate || samePage(candidate.url, home.href)) continue;
    const key = candidate.url.replace(/^https?:\/\/(?:www\.)?/, "");
    const existing = byUrl.get(key);
    if (!existing || (candidate.linked && !existing.linked)) byUrl.set(key, candidate);
  }

  const ranked = [...byUrl.values()].sort(
    (a, b) => Number(b.linked) - Number(a.linked) || a.depth - b.depth || a.url.length - b.url.length,
  );
  const picked: PageCandidate[] = [];
  for (const type of PRIORITY) {
    if (picked.length >= budget) break;
    const next = ranked.find((candidate) => candidate.type === type && !picked.includes(candidate));
    if (next) picked.push(next);
  }
  // Sites that name their pages their own way would otherwise be judged on the homepage alone:
  // fall back to up to two shallow pages the homepage links to (never legal, login, blog or careers pages).
  if (picked.length < 2) {
    const taken = new Set(picked.map((candidate) => candidate.url.replace(/^https?:\/\/(?:www\.)?/, "")));
    const extra = links
      .map((link) => classifyUrl(link.url, home, { linked: link.linked, title: link.title, untyped: true }))
      .filter((candidate): candidate is PageCandidate => candidate !== null && !samePage(candidate.url, home.href) && !taken.has(candidate.url.replace(/^https?:\/\/(?:www\.)?/, "")))
      .sort((a, b) => a.url.length - b.url.length);
    for (const candidate of extra) {
      if (picked.length >= Math.min(budget, 2)) break;
      if (!picked.some((other) => samePage(other.url, candidate.url))) picked.push(candidate);
    }
  }
  return picked;
}
