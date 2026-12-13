import type { Competitor, RejectedCandidate, RejectionReason, ResearchStrategy } from "@/lib/intelligence/opportunities";
import { normalizeForMatch } from "@/lib/server/intelligence/evidence";
import { looksAddressedToAi } from "@/lib/server/research/candidates";
import type { ProductBrief } from "@/lib/server/opportunities/brief";
import { blockedReason, HIRING_THREAD, needsPageRead, type FoundSource } from "@/lib/server/opportunities/sources";
import { isPublishingPlatform } from "@/lib/server/opportunities/profiles";

/**
 * Stage 1 of candidate screening: deterministic, from search metadata alone
 * (URL, title, snippet, provider facts). Costs nothing, so it runs on every
 * candidate. Each rule targets a failure seen in the Checkpoint B benchmark:
 * opaque redirects, SEO listicles and videos, people launching or building
 * a competing product, and closed or stale discussions.
 *
 * Survivors get a priority score so the scarce reads and model calls go to
 * the candidates most likely to be useful.
 */

const DAY_MS = 86_400_000;

export type ScreenContext = {
  brief: ProductBrief;
  strategy: ResearchStrategy;
  competitors: Competitor[];
  now: number;
  recencyDays: number;
};

export function rejection(source: FoundSource, reason: RejectionReason, detail: string | null = null): RejectedCandidate {
  return { url: source.url, title: source.title?.slice(0, 300) ?? null, provider: source.provider, track: source.track, reason, detail: detail?.slice(0, 300) ?? null };
}

/** Listicles, guides, comparisons and reviews: about tools, not by someone with the problem. */
export const LISTICLE_TITLE = /\b(?:best|top \d+|\d+ (?:best|top|great)|alternatives? to|vs\.?|versus|review(?:s|ed)?|comparison|compared|ultimate guide|guide to|how to|what is|tips|tools? for|\d+ ways|ranked|roundup|round-up)\b/i;
/** Paths and hosts that hold articles, docs or media rather than a business describing itself. */
const ARTICLE_PATH = /\/(?:blog|blogs|news|articles?|posts?|insights|resources|learn|guides?|glossary|wiki|docs?|documentation|help|support|kb|knowledge(?:-base)?|academy|tutorials?|podcast|webinars?|events?)(?:\/|$)/i;
const MEDIA_HOST = /(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com|medium\.com|substack\.com|wikipedia\.org|forbes\.com|entrepreneur\.com|techcrunch\.com|businessinsider\.com|hubspot\.com|zapier\.com|geeksforgeeks\.org|scribd\.com|slideshare\.net|issuu\.com|notion\.site)$/i;
const DOCUMENT_PATH = /\.(?:pdf|docx?|pptx?|xlsx?)$/i;
/** Pages that invite submissions are channels, not buyers. */
export const CHANNEL_PAGE = /\b(?:submit (?:your|a) (?:tool|product|app|startup|site|listing)|add your (?:tool|product|app|startup|listing)|list your (?:tool|product|app|business)|get listed|sponsor (?:this|our|the) newsletter|advertise (?:with|in) (?:us|our)|become a partner|partner program|app marketplace|integrations? directory)\b/i;
const SHOW_HN = /^show hn\b/i;
const ASKING = /\b(?:looking for|recommend|recommendations?|suggestions?|alternative|anyone (?:know|use|tried)|what (?:do|are) (?:you|people|folks) us(?:e|ing)|what(?:'s| is) the best|which (?:\w+ ){0,2}(?:should|do|to)|how (?:do|can|should) (?:i|we|you)|any (?:good )?(?:tool|service|app|api)|is there (?:a|an|any)|need (?:a|an)|switch(?:ing)? from|frustrat|fed up|annoy|broken|expensive|struggl|keeps? (?:failing|breaking))\b|\?/i;
/** A title phrased as someone's own question ("Which link tracker should we use?"), not a roundup. */
const ASKING_TITLE = /\?\s*$|\b(?:looking for|any (?:good )?(?:tool|service|app|api)s?|anyone (?:know|use|tried)|is there (?:a|an|any)|what (?:do|are) (?:you|people|folks) us(?:e|ing)|recommendations? for|help (?:me )?(?:choose|pick))\b/i;

/**
 * Forum and Q&A threads: a title like "How to get tool calls to pick one
 * tool" is someone's question there, not a how-to article. Recognised by
 * host or path, so it works for any community software.
 */
const DISCUSSION_HOST = /^(?:community|forum|forums|discuss|discussion|discourse|talk|answers|support-community|devforum|devforums)\.|(?:^|\.)(?:stackoverflow\.com|stackexchange\.com|serverfault\.com|superuser\.com|warriorforum\.com|indiehackers\.com|lemmy\.[a-z.]+|news\.ycombinator\.com|lobste\.rs|devforums\.com)$/i;
const DISCUSSION_PATH = /\/(?:t|threads?|topics?|discussions?|questions?|forums?|community|viewtopic(?:\.php)?|showthread(?:\.php)?|posts?\/\d+)(?:[/.?]|$)/i;

export function isDiscussionPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (DISCUSSION_HOST.test(host)) return true;
    // A discussion path on a site that isn't a known publisher (blogs use /posts/ too, so only numbered posts count).
    return DISCUSSION_PATH.test(parsed.pathname) && !MEDIA_HOST.test(host);
  } catch {
    return false;
  }
}

/** A company's own engineering write-up ("How we built…", /engineering/…): its own work, in its own words. */
const ENGINEERING_POST_PATH = /\/(?:engineering|eng|tech|tech-blog|engineering-blog|dev-blog|devblog)(?:\/|$)/i;
const OWN_WORK_TITLE = /\b(?:how we|we built|we(?:'re| are) building|we moved|we migrated|we scaled|our (?:journey|approach|stack|architecture|agents?|platform|system|pipeline)|lessons (?:from|learned)|behind the scenes|under the hood|inside (?:our|the)|building (?:our|an?|the))\b/i;
const BUSINESS_MARKERS = /\b(?:our (?:clients?|team|services|work|agency|customers)|we (?:help|work with|manage|run|build|provide|offer)|case stud(?:y|ies)|services|agency|for clients|about us)\b/i;

function domainOf(source: FoundSource): string {
  return source.meta.pageDomain ?? "";
}

function isDomainOf(domain: string, target: string | null): boolean {
  return Boolean(target) && (domain === target || domain.endsWith(`.${target}`));
}

/** Whether text names the product category (e.g. "url shortener"), by the strategy's terms. */
export function namesCategory(text: string, strategy: ResearchStrategy): boolean {
  const normal = normalizeForMatch(text).replace(/[-_]/g, " ");
  return strategy.categoryTerms.some((term) => {
    const needle = normalizeForMatch(term).replace(/[-_]/g, " ");
    return needle.length >= 3 && normal.includes(needle);
  });
}

const USES_TOOL = /\b(?:use|uses|used|using|with|via|through|switched to|moved to|rely on|relies on|tried|chose|pay for|paying for)\b(?: \S+){0,4}\s*$/;

/**
 * Whether a site sells something in the product's category: "link
 * management platform", "URL shortener for teams" (the category followed
 * by a product noun or a target market). Used to catch
 * competitors the model mistakes for customers.
 */
export function sellsCategory(text: string, strategy: ResearchStrategy): boolean {
  const normal = normalizeForMatch(text).replace(/[-_]/g, " ");
  return strategy.categoryTerms.some((term) => {
    const needle = normalizeForMatch(term).replace(/[-_]/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (needle.length < 3) return false;
    const pattern = new RegExp(`\\b${needle}s? (?:platform|software|tool|service|api|app|product|solution|for teams|for agencies|for marketers|for developers|for businesses)\\b`, "g");
    // "we use a link management tool" describes a buyer, not a seller.
    return [...normal.matchAll(pattern)].some((match) => !USES_TOOL.test(normal.slice(Math.max(0, (match.index ?? 0) - 40), match.index ?? 0)));
  });
}

export function ageInDays(publishedAt: string | null, now: number): number | null {
  if (!publishedAt) return null;
  const time = Date.parse(publishedAt);
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.floor((now - time) / DAY_MS));
}

/** Agent nouns that name a product type ("shortener", "mailer", "scheduler"), from the category terms. */
function productNouns(strategy: ResearchStrategy): string[] {
  return strategy.categoryTerms.flatMap((term) => {
    const last = normalizeForMatch(term).split(" ").pop() ?? "";
    return last.length >= 6 && /(?:er|or)$/.test(last) ? [last] : [];
  });
}

/** Products bought by engineering teams (developer tools, or business software with a developer audience the strategy chose). */
export function developerBuyers(context: Pick<ScreenContext, "strategy">): boolean {
  return context.strategy.archetype === "developer_infrastructure";
}

/** Products bought by individuals: prospects are people found through their own public writing. */
export function individualBuyers(strategy: ResearchStrategy): boolean {
  return strategy.archetype === "prosumer_tool" || strategy.archetype === "consumer_app";
}

const FIRST_PERSON = /\b(?:I|I'm|I've|my|me)\b/;

/** Returns a rejection, or null if the candidate may proceed. */
export function screenCandidate(source: FoundSource, context: ScreenContext): RejectedCandidate | null {
  const { brief, strategy, competitors } = context;
  const title = source.title ?? "";
  const meta = `${title} ${source.snippet}`;

  if (needsPageRead(source.provider)) {
    if (source.meta.opaque) return rejection(source, "opaque_redirect", "The search engine returned an encoded redirect instead of the page.");
    const blocked = blockedReason(source.url);
    if (blocked) return rejection(source, "blocked_source", blocked);
    const domain = domainOf(source);
    if (isDomainOf(domain, brief.domain)) return rejection(source, "self_reference");
    const competitor = competitors.find((item) => isDomainOf(domain, item.domain));
    if (competitor) return rejection(source, "direct_competitor", `${competitor.name}'s own site`);
    let path = "";
    try {
      path = new URL(source.url).pathname;
    } catch {
      return rejection(source, "unsafe_url");
    }
    // For individual buyers, a person's own post (on their site or a publishing platform) is the evidence.
    const individuals = source.track === "customers" && individualBuyers(strategy);
    const ownPost = individuals && (isPublishingPlatform(source.url) || !MEDIA_HOST.test(domain));
    const discussion = isDiscussionPage(source.url);
    // A forum on a publisher's subdomain (community.hubspot.com) is a forum, not the publisher.
    const mediaHost = MEDIA_HOST.test(domain) && !(discussion && source.track !== "customers");
    if ((mediaHost && !ownPost) || DOCUMENT_PATH.test(path)) return rejection(source, "generic_article", "A video, publisher or document, not a person or company with the problem.");
    if (source.track === "customers") {
      // Developer tools are bought by engineering teams, whose own engineering posts are the best evidence of the workflow.
      const engineeringPost = developerBuyers(context) && !LISTICLE_TITLE.test(title) && (ENGINEERING_POST_PATH.test(path) || OWN_WORK_TITLE.test(title));
      if (LISTICLE_TITLE.test(title) || (ARTICLE_PATH.test(path) && !individuals && !engineeringPost)) return rejection(source, "generic_article", "An article or guide, not a business describing its own work.");
      if (CHANNEL_PAGE.test(meta)) return rejection(source, "channel_not_customer", "A page inviting submissions: a channel, not a buyer.");
      if (namesCategory(title, strategy)) return rejection(source, "competitor_marketing", "The page title names the product category: likely a vendor.");
    }
    // A forum thread is someone's own question or report, whatever its title says.
    if (source.track === "demand" && !discussion && LISTICLE_TITLE.test(title) && !ASKING_TITLE.test(title)) return rejection(source, "generic_article", "A list or comparison article, not someone asking.");
    if (source.track === "distribution" && LISTICLE_TITLE.test(title) && !CHANNEL_PAGE.test(meta)) return rejection(source, "generic_article", "An article listing channels, not a channel.");
  }

  if (source.provider === "hackernews") {
    // People launching a product in this category are competitors, not demand.
    if (source.sourceType === "forum_post" && SHOW_HN.test(title) && namesCategory(meta, strategy)) return rejection(source, "competitor_launch", title);
    if (source.sourceType === "forum_comment" && SHOW_HN.test(source.meta.threadTitle ?? "") && namesCategory(source.meta.threadTitle ?? "", strategy)) {
      return rejection(source, "competitor_launch", `A comment on someone's launch: ${source.meta.threadTitle}`);
    }
  }

  if (source.provider === "github" && source.meta.repository) {
    const repo = normalizeForMatch(source.meta.repository.replace(/[-_/]/g, " "));
    const own = normalizeForMatch(brief.name).replace(/\s+/g, " ");
    if (own.length >= 3 && repo.split(" ").includes(own)) return rejection(source, "self_reference", "The product's own repository");
    if (source.meta.state === "closed") return rejection(source, "resolved", "The issue is closed");
    // An organisation's repository on the customers track: a vendor's own SDK or a tool in the category is a competitor.
    if (source.sourceType === "repository" && namesCategory(`${source.title ?? ""} ${source.snippet}`, strategy)) return rejection(source, "competitor_marketing", "The repository describes a product in this category.");
    // A repository named after the category is building one.
    if (namesCategory(repo, strategy) || productNouns(strategy).some((noun) => repo.split(" ").includes(noun))) {
      return rejection(source, "builds_competitor", `${source.meta.repository} appears to be a ${strategy.categoryTerms[0] ?? "competing"} project.`);
    }
  }

  if (HIRING_THREAD.test(source.meta.threadTitle ?? "") || HIRING_THREAD.test(title)) return rejection(source, "hiring_post", source.meta.threadTitle ?? null);
  if (source.body && looksAddressedToAi(source.body)) return rejection(source, "prompt_injection");
  const age = ageInDays(source.publishedAt, context.now);
  const limit = source.track === "demand" ? context.recencyDays : context.recencyDays * 3;
  if (age !== null && age > limit) return rejection(source, "stale", `Published ${source.publishedAt?.slice(0, 10)}`);
  return null;
}

/**
 * Priority for scarce reads and model calls: track-specific markers in the
 * title and snippet, freshness for demand, and how many queries found it.
 * Not shown to the founder; it only orders work.
 */
export function priority(source: FoundSource, context: ScreenContext): number {
  const meta = `${source.title ?? ""} ${source.snippet}`;
  let score = Math.min(source.hits, 3);
  if (source.track === "demand") {
    if (ASKING.test(source.body?.slice(0, 1_500) ?? meta)) score += 4;
    if (needsPageRead(source.provider) && isDiscussionPage(source.url)) score += 2;
    const age = ageInDays(source.publishedAt, context.now);
    if (age !== null) score += age <= 30 ? 3 : age <= 90 ? 2 : age <= 180 ? 1 : 0;
    if (source.provider === "github" && source.angle !== "technical_requirement") score -= 2;
  }
  if (source.track === "customers") {
    if (BUSINESS_MARKERS.test(meta)) score += 3;
    if (individualBuyers(context.strategy) && FIRST_PERSON.test(meta)) score += 3;
    try {
      const path = new URL(source.url).pathname;
      if (path === "/" || /^\/(?:services?|solutions?|about|work|case-stud(?:y|ies)|what-we-do)\b/i.test(path)) score += 2;
    } catch {
      // Unparseable URLs were screened out already.
    }
  }
  if (source.track === "distribution" && CHANNEL_PAGE.test(meta)) score += 4;
  return score;
}

/**
 * Compact representation for the model: the paragraphs that matter, in
 * order, up to `max` characters. Text is selected, never rewritten, so a
 * quote from the excerpt is still a quote from the source.
 */
export function compactExcerpt(text: string, terms: string[], max: number): string {
  if (text.length <= max) return text;
  const paragraphs = text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const needles = terms.map((term) => normalizeForMatch(term)).filter((term) => term.length >= 4);
  const scored = paragraphs.map((part, index) => {
    const normal = normalizeForMatch(part);
    const hits = needles.filter((needle) => normal.includes(needle)).length + (ASKING.test(part) || BUSINESS_MARKERS.test(part) || CHANNEL_PAGE.test(part) ? 2 : 0);
    return { part, index, hits: index === 0 ? hits + 1 : hits };
  });
  const chosen = new Set<number>();
  let used = 0;
  for (const item of [...scored].sort((a, b) => b.hits - a.hits || a.index - b.index)) {
    const size = Math.min(item.part.length, 700) + 2;
    if (used + size > max) continue;
    chosen.add(item.index);
    used += size;
  }
  return scored
    .filter((item) => chosen.has(item.index))
    .map((item) => (item.part.length > 700 ? item.part.slice(0, 700) : item.part))
    .join("\n\n");
}
