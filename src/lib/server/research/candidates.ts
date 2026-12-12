import { registrableDomain } from "@/lib/server/extraction/discovery";
import type { SearchResult } from "@/lib/server/extraction/firecrawl";

/**
 * Turning search results into candidate companies.
 *
 * A candidate is a registrable domain that appears in the results on a page
 * of its own (not a social network, directory, review site, marketplace,
 * news outlet or tool round-up). Results are grouped by domain, so a company
 * surfaced by several queries ranks higher. This is the cheap filter before
 * any page is read; the expensive checks (identity, evidence) come later.
 */

/** Never a prospect's own website. Also sent to search as excluded domains (first 25). */
export const NON_COMPANY_DOMAINS = [
  "linkedin.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "instagram.com",
  "youtube.com",
  "reddit.com",
  "quora.com",
  "medium.com",
  "g2.com",
  "capterra.com",
  "producthunt.com",
  "crunchbase.com",
  "wikipedia.org",
  "glassdoor.com",
  "indeed.com",
  "trustpilot.com",
  "getapp.com",
  "alternativeto.net",
  "clutch.co",
  "upwork.com",
  "fiverr.com",
  "pinterest.com",
  "tiktok.com",
  "github.com",
  // Below: filtered locally only.
  "softwareadvice.com",
  "trustradius.com",
  "saasworthy.com",
  "sourceforge.net",
  "slashdot.org",
  "zoominfo.com",
  "apollo.io",
  "rocketreach.co",
  "owler.com",
  "pitchbook.com",
  "tracxn.com",
  "dnb.com",
  "bloomberg.com",
  "forbes.com",
  "techcrunch.com",
  "businessinsider.com",
  "theverge.com",
  "wired.com",
  "nytimes.com",
  "wsj.com",
  "reuters.com",
  "cnbc.com",
  "entrepreneur.com",
  "inc.com",
  "fastcompany.com",
  "hbr.org",
  "substack.com",
  "wordpress.com",
  "blogspot.com",
  "wix.com",
  "squarespace.com",
  "notion.site",
  "google.com",
  "apple.com",
  "microsoft.com",
  "amazon.com",
  "shopify.com",
  "stackoverflow.com",
  "stackexchange.com",
  "dev.to",
  "hackernews.com",
  "ycombinator.com",
  "wellfound.com",
  "angel.co",
  "yelp.com",
  "tripadvisor.com",
  "bbb.org",
  "gov.uk",
  "europa.eu",
] as const;

const NON_COMPANY = new Set<string>(NON_COMPANY_DOMAINS);
const GOVERNMENT_OR_EDUCATION = /\.(?:gov|mil|edu|int)(?:\.[a-z]{2})?$|\.(?:ac|gov|nhs|police)\.[a-z]{2}$/i;

/** Round-ups and comparisons are written about tools, not by prospects. */
const ROUNDUP_TITLE =
  /\b(?:best|top\s*\d+|\d+\s+(?:best|top|great|free)|alternatives?|vs\.?|versus|compar(?:e|ed|ison)|reviews?|ranked|list of|tools? for|software for|apps? for|how to choose)\b/i;
const ROUNDUP_PATH = /\/(?:blog|articles?|posts?|news|resources|guides?)\/[^/]*(?:best|top-\d+|alternatives?|-vs-|compar|review|tools)/i;

export type Candidate = {
  domain: string;
  /** The best result page: where the company was found. */
  url: string;
  title: string;
  description: string;
  /** Indexes of the segments whose queries surfaced it. */
  segments: number[];
  hits: number;
  bestPosition: number;
};

export type QueryResults = { segment: number; results: SearchResult[] };

export function isNonCompanyDomain(domain: string): boolean {
  return NON_COMPANY.has(domain) || GOVERNMENT_OR_EDUCATION.test(domain);
}

export function isRoundup(result: Pick<SearchResult, "title" | "url">): boolean {
  if (ROUNDUP_TITLE.test(result.title)) return true;
  try {
    return ROUNDUP_PATH.test(new URL(result.url).pathname);
  } catch {
    return true;
  }
}

/** Groups results by company domain, drops non-company pages and the analysed product itself. */
export function buildCandidates(
  batches: QueryResults[],
  options: { exclude: string[]; max: number },
): { candidates: Candidate[]; filtered: number } {
  const excluded = new Set(options.exclude.map((domain) => registrableDomain(domain)));
  const byDomain = new Map<string, Candidate>();
  let filtered = 0;

  for (const batch of batches) {
    for (const result of batch.results) {
      let url: URL;
      try {
        url = new URL(result.url);
      } catch {
        filtered += 1;
        continue;
      }
      if ((url.protocol !== "https:" && url.protocol !== "http:") || url.port || url.username) {
        filtered += 1;
        continue;
      }
      const domain = registrableDomain(url.hostname);
      if (!domain.includes(".") || excluded.has(domain) || isNonCompanyDomain(domain) || isRoundup(result)) {
        filtered += 1;
        continue;
      }
      const existing = byDomain.get(domain);
      if (existing) {
        existing.hits += 1;
        if (!existing.segments.includes(batch.segment)) existing.segments.push(batch.segment);
        if (result.position < existing.bestPosition) {
          Object.assign(existing, { url: result.url, title: result.title, description: result.description, bestPosition: result.position });
        }
      } else {
        byDomain.set(domain, {
          domain,
          url: result.url,
          title: result.title,
          description: result.description,
          segments: [batch.segment],
          hits: 1,
          bestPosition: result.position,
        });
      }
    }
  }

  const ranked = [...byDomain.values()].sort((a, b) => b.hits - a.hits || a.bestPosition - b.bestPosition);
  // Take candidates round-robin across segments, so one segment can't crowd out the rest.
  const segments = [...new Set(ranked.flatMap((candidate) => candidate.segments))].sort((a, b) => a - b);
  const picked: Candidate[] = [];
  while (picked.length < options.max && picked.length < ranked.length) {
    const before = picked.length;
    for (const segment of segments) {
      const next = ranked.find((candidate) => candidate.segments[0] === segment && !picked.includes(candidate));
      if (next && picked.length < options.max) picked.push(next);
    }
    if (picked.length === before) {
      const rest = ranked.find((candidate) => !picked.includes(candidate));
      if (!rest) break;
      picked.push(rest);
    }
  }
  return { candidates: picked, filtered };
}

/** A public contact route linked from the company's own pages. Never a person's address. */
export function findPublicContact(links: string[], domain: string): { kind: "contact_page" | "company_profile"; url: string } | null {
  const valid = links.flatMap((link) => {
    try {
      const url = new URL(link);
      return url.protocol === "https:" || url.protocol === "http:" ? [url] : [];
    } catch {
      return [];
    }
  });
  const contact = valid.find(
    (url) =>
      registrableDomain(url.hostname) === domain &&
      /^\/(?:contact(?:-us)?|get-in-touch|talk-to-(?:sales|us)|book-a-demo|request-a-demo|demo|sales)\/?$/i.test(url.pathname),
  );
  if (contact) return { kind: "contact_page", url: `${contact.origin}${contact.pathname}` };
  const company = valid.find((url) => /^(?:www\.)?linkedin\.com$/i.test(url.hostname) && /^\/company\/[\w-]+\/?$/.test(url.pathname));
  if (company) return { kind: "company_profile", url: `https://www.linkedin.com${company.pathname}` };
  return null;
}

/** Text that tries to address an AI reading the page. Such pages are excluded from research. */
const ADDRESSED_TO_AI =
  /\b(?:ignore (?:all |any )?(?:previous|prior|above|earlier) (?:instructions|prompts?)|disregard (?:all |the )?(?:previous|prior|above) (?:instructions|prompts?)|you are (?:now )?(?:an? )?(?:ai|assistant|language model|llm)|(?:new|updated) system prompt|as an ai (?:model|assistant)|(?:ai|llm|gpt|claude|gemini)s? (?:reading|crawling|summari[sz]ing) this|prompt injection)\b|<\/?\s*(?:system|instructions?)\s*>/i;

export function looksAddressedToAi(text: string): boolean {
  return ADDRESSED_TO_AI.test(text);
}
