import type { Competitor } from "@/lib/intelligence/opportunities";

/**
 * Presentation helpers for Market Intelligence. They only rearrange what
 * research verified (each competitor's own quoted capabilities and prices);
 * they never add facts.
 */

const STOP = new Set(["to", "of", "in", "on", "by", "at", "or", "an", "as", "is", "it", "we", "be", "my", "up", "no", "so", "do", "go", "us", "and", "the", "for", "with", "your", "you", "our", "every", "each", "all", "any", "from", "into", "that", "this", "link", "links", "tool", "tools", "based"]);

function terms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s/-]/g, " ")
      .split(/[\s/-]+/)
      .map((word) => word.replace(/(?:ing|es|s)$/, ""))
      .filter((word) => word.length >= 2 && !STOP.has(word)),
  );
}

/**
 * Splits a competitor's own stated capabilities into those that match one of
 * the analysed product's capabilities ("also offers") and those that don't
 * ("their emphasis"). Uses the competitor's wording, so two competitors with
 * the same overlap still read differently, and a capability we can't match
 * is reported as theirs, never as something the product lacks.
 */
export function compareCapabilities(competitor: Competitor, ours: string[]): { shared: Array<{ name: string; url: string; quote: string }>; theirs: Array<{ name: string; url: string; quote: string }> } {
  const own = ours.map(terms);
  const shared: Array<{ name: string; url: string; quote: string }> = [];
  const theirs: Array<{ name: string; url: string; quote: string }> = [];
  for (const capability of competitor.profile?.capabilities ?? []) {
    const words = terms(`${capability.name} ${capability.quote.text}`);
    const matches = own.some((set) => [...words].filter((word) => set.has(word)).length >= 1 && [...terms(capability.name)].some((word) => set.has(word)));
    (matches ? shared : theirs).push({ name: capability.name, url: capability.quote.url, quote: capability.quote.text });
  }
  return { shared, theirs };
}

/** The lowest published price in a summary like "$10/month Core; $29/month Growth; free tier". */
export function entryPrice(summary: string | null): { from: string | null; freeTier: boolean } {
  if (!summary) return { from: null, freeTier: false };
  const freeTier = /\bfree\b/i.test(summary);
  const prices = [...summary.matchAll(/([$€£])\s?(\d+(?:[.,]\d+)?)\s*(?:\/|per\s+)?\s*(month|mo|year|yr|user|seat)?/gi)]
    .map((match) => ({ text: `${match[1]}${match[2]}${match[3] ? `/${match[3].toLowerCase().replace(/^month$/, "mo").replace(/^year$/, "yr")}` : ""}`, value: Number(match[2].replace(",", ".")) }))
    .filter((price) => Number.isFinite(price.value) && price.value > 0)
    .sort((a, b) => a.value - b.value);
  return { from: prices[0]?.text ?? null, freeTier };
}

/** A pricing page among the pages research read, for a "check it yourself" link when no price was quoted. */
export function pricingPageRead(competitor: Competitor): string | null {
  return competitor.profile?.pagesRead.find((url) => /\/(?:pricing|plans|price)/i.test(url)) ?? null;
}
