import type { ExtractedSource } from "@/lib/server/extraction/website";

/**
 * Checks that a quote the model attributes to the website actually appears in
 * the extracted text. Matching ignores case, Markdown punctuation, typographic
 * quotes and whitespace, and allows "..." between quoted fragments.
 */

export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[*_`#>[\]|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type SourceIndex = {
  keys: Set<string>;
  text: Map<string, string>;
};

export function buildSourceIndex(sources: ExtractedSource[]): SourceIndex {
  const text = new Map<string, string>();
  for (const source of sources) {
    text.set(
      source.key,
      normalizeForMatch(
        [
          source.title,
          source.description,
          ...source.headings,
          // The measured hero is what visitors read, even when scraped text splits or animates it.
          ...(source.hero ? [source.hero.eyebrow, source.hero.headline, source.hero.supporting, source.hero.primaryCta, source.hero.secondaryCta] : []),
          source.content,
        ]
          .filter(Boolean)
          .join("\n"),
      ),
    );
  }
  return { keys: new Set(text.keys()), text };
}

/** Keeps only citations to sources that exist; deduplicated, at most 8. */
export function validSourceKeys(index: SourceIndex, keys: string[]): string[] {
  return [...new Set(keys.map((key) => key.trim().toUpperCase()))].filter((key) => index.keys.has(key)).slice(0, 8);
}

/** True when every fragment of the quote is found in one of the cited sources (or any source if none cited). */
export function verifyEvidence(index: SourceIndex, evidence: string, cited: string[]): boolean {
  if ((evidence.match(/[“]/gu)?.length ?? 0) !== (evidence.match(/[”]/gu)?.length ?? 0) || (evidence.match(/"/gu)?.length ?? 0) % 2 !== 0) return false;
  const fragments = evidence
    .split(/\.{3}|…/)
    .map((fragment) => normalizeForMatch(fragment).replace(/^["']+|["']+$/g, "").trim())
    .filter((fragment) => fragment.length > 0);
  if (fragments.length === 0 || (fragments.join(" ").match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3) return false;

  const haystacks = (cited.length > 0 ? cited : [...index.keys]).map((key) => index.text.get(key) ?? "");
  return haystacks.some((haystack) => fragments.every((fragment) => haystack.includes(fragment)));
}
