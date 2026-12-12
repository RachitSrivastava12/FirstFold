import { z } from "zod";

/**
 * The homepage hero as a visitor sees it, extracted deterministically (never
 * by the model) so the product can't confidently misquote a founder's
 * headline.
 *
 * - "rendered": measured in a real browser render (font size and position),
 *   so an SEO-style H1 eyebrow can't be mistaken for the headline.
 * - "structure": taken from the page structure when measurement wasn't
 *   available. Always low confidence: the first heading is not necessarily
 *   the line visitors read first.
 */
export const HERO_METHODS = ["rendered", "structure"] as const;
export const HERO_CONFIDENCE = ["high", "medium", "low"] as const;

export const heroSchema = z.object({
  method: z.enum(HERO_METHODS),
  confidence: z.enum(HERO_CONFIDENCE),
  /** Small line above the headline (a label, category or SEO H1). */
  eyebrow: z.string().min(1).max(300).nullable(),
  headline: z.string().min(1).max(300).nullable(),
  supporting: z.string().min(1).max(600).nullable(),
  primaryCta: z.string().min(1).max(80).nullable(),
  secondaryCta: z.string().min(1).max(80).nullable(),
  /** The page's first H1, which may differ from the visual headline. */
  semanticH1: z.string().min(1).max(300).nullable(),
  /** Other lines that compete for the headline when it's ambiguous. */
  alternatives: z.array(z.string().min(1).max(300)).max(3),
  notes: z.array(z.string().max(240)).max(4),
});

export type Hero = z.infer<typeof heroSchema>;

/** True when the hero is reliable enough to state as fact. */
export function isHeroReliable(hero: Hero | null | undefined): hero is Hero & { headline: string } {
  return Boolean(hero?.headline) && hero?.method === "rendered" && hero.confidence !== "low";
}
