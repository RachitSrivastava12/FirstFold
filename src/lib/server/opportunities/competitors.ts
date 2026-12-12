import { z } from "zod";
import type { Competitor } from "@/lib/intelligence/opportunities";
import { normalizeForMatch } from "@/lib/server/intelligence/evidence";
import { topicTerms } from "@/lib/server/research/model";
import type { ProductBrief } from "@/lib/server/opportunities/brief";

/**
 * Competitor discovery, bounded: the strategy call suggests candidates, then
 * each candidate's own homepage must confirm it (name on the page, and work
 * that overlaps the product's capabilities). Suggestions that can't be
 * confirmed are dropped. No market share, size or advantage is produced.
 */

export const competitorProposalSchema = z.object({
  competitors: z
    .array(
      z.object({
        name: z.string().describe("The product or company name as it brands itself."),
        homepage: z.string().describe("Its homepage URL if you are confident of it, e.g. https://example.com. Empty if unsure."),
        kind: z.enum(["direct", "adjacent", "substitute", "open_source"]).describe(
          "direct: sells the same capability to the same users. adjacent: overlapping capability or users. substitute: a different kind of product used for the same job. open_source: a free self-hosted project.",
        ),
      }),
    )
    .describe("Up to 6 well-known alternatives, most direct first. Never invent one; fewer is fine."),
  manualSubstitutes: z.array(z.string()).describe("Up to 3 non-product ways people do this job today, e.g. 'spreadsheets', 'a cron job and a script'."),
});
export type CompetitorProposal = z.infer<typeof competitorProposalSchema>;

/** Cleans a model- or founder-supplied homepage into an https origin, or null. */
export function homepageUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed) ? `https://${trimmed}` : null;
  if (!withScheme) return null;
  try {
    const url = new URL(withScheme);
    if (url.port || url.username || !url.hostname.includes(".")) return null;
    return `https://${url.hostname.toLowerCase()}/`;
  } catch {
    return null;
  }
}

export type CompetitorPage = { url: string; title: string | null; description: string | null; content: string };

/** Terms the product and a page share, ignoring the generic ones every SaaS site uses. */
const GENERIC = new Set(["platform", "solution", "business", "team", "free", "start", "simple", "easy", "fast", "powerful", "customer", "product", "service", "work", "tool", "software", "online", "data", "manage", "build"]);

export function sharedTerms(brief: ProductBrief, page: CompetitorPage): string[] {
  const productTerms = topicTerms([brief.category ?? "", ...brief.capabilities.map((item) => item.text), ...brief.problems]);
  const pageTerms = topicTerms([page.title ?? "", page.description ?? "", page.content.slice(0, 4_000)]);
  return [...productTerms].filter((term) => pageTerms.has(term) && !GENERIC.has(term)).slice(0, 8);
}

/**
 * Confirms a suggested competitor against its own homepage. Returns null when
 * the page doesn't name it or doesn't describe overlapping work.
 */
export function verifyCompetitor(
  suggestion: { name: string; kind: Competitor["kind"]; basis: Competitor["basis"] },
  page: CompetitorPage | null,
  brief: ProductBrief,
  retrievedAt: string,
): Competitor | null {
  const name = suggestion.name.trim().slice(0, 120);
  if (normalizeForMatch(name).length < 2 || normalizeForMatch(name) === normalizeForMatch(brief.name)) return null;
  if (!page) {
    // Founder-named competitors stay even when we couldn't read their site.
    return suggestion.basis === "founder"
      ? { name, domain: null, url: null, kind: suggestion.kind, basis: "founder", positioning: null, overlap: [], retrievedAt: null }
      : null;
  }
  let domain: string;
  try {
    domain = new URL(page.url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  if (domain === brief.domain || domain.endsWith(`.${brief.domain}`)) return null;
  const pageText = normalizeForMatch(`${page.title ?? ""} ${page.description ?? ""} ${page.content}`);
  const named = pageText.includes(normalizeForMatch(name)) || normalizeForMatch(name).replace(/[^a-z0-9]/g, "") === domain.split(".")[0];
  const overlap = sharedTerms(brief, page);
  if (suggestion.basis === "public" && (!named || overlap.length < 3)) return null;
  const positioning = (page.description?.trim() || page.title?.trim() || null)?.slice(0, 400) ?? null;
  return { name, domain, url: `https://${domain}/`, kind: suggestion.kind, basis: suggestion.basis, positioning, overlap, retrievedAt };
}

/** Founder input may be a name ("Bitly") or a domain ("bitly.com"). */
export function parseFounderCompetitor(value: string): { name: string; homepage: string | null } {
  const homepage = homepageUrl(value);
  if (homepage && /\.[a-z]{2,}\/?$/i.test(value.trim())) {
    const label = new URL(homepage).hostname.replace(/^www\./, "").split(".")[0];
    return { name: label.charAt(0).toUpperCase() + label.slice(1), homepage };
  }
  return { name: value.trim(), homepage: null };
}
