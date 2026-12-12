import { z } from "zod";

/**
 * What the website read covered, so every page can say honestly what it is
 * based on. Persisted with the analysis (analyses.coverage).
 */
export const SKIP_REASONS = ["budget", "time", "failed", "blocked", "empty", "off_site"] as const;

export const coverageSchema = z.object({
  /** Relevant pages found (homepage links + sitemap), before the budget. */
  discovered: z.number().int().min(0),
  /** Most sub-pages we'll read for one analysis. */
  budget: z.number().int().min(0),
  sitemapUsed: z.boolean(),
  heroMethod: z.enum(["rendered", "structure", "none"]),
  skipped: z
    .array(z.object({ url: z.string().max(2048), type: z.string().max(40), reason: z.enum(SKIP_REASONS) }))
    .max(40),
  /** Page types we looked for and didn't find on the site. */
  notFound: z.array(z.string().max(40)).max(10),
});

export type Coverage = z.infer<typeof coverageSchema>;
