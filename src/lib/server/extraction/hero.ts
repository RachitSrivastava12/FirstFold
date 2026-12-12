import { z } from "zod";
import { heroSchema, type Hero } from "@/lib/intelligence/hero";

/**
 * Hero detection.
 *
 * The first heading in scraped Markdown is often not the headline visitors
 * see: many sites use a small SEO H1 as an eyebrow and set the display line
 * in a <span> or <p>. So the homepage scrape runs HERO_PROBE_SCRIPT in the
 * rendered page (Firecrawl `executeJavascript` action), which measures the
 * visible text near the top: font size, weight, position, and whether it's a
 * button or link. `detectHero` then classifies those measurements. When the
 * measurement isn't available, `heroFromStructure` falls back to the page
 * structure and says so (low confidence).
 */

/** Runs in the target page. Returns a JSON string; must not throw. */
export const HERO_PROBE_SCRIPT = `(() => {
  try {
    const vh = Math.min(window.innerHeight || 800, 1000);
    const limit = vh * 1.4;
    const out = [];
    const seen = new Set();
    const chrome = 'nav,footer,[role="navigation"],[role="dialog"],[aria-modal="true"],[role="banner"] nav';
    for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,a,button,[role="button"],span,div,li,strong,em,small,label')) {
      if (out.length >= 90) break;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.top > limit || r.bottom < 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
      const act = el.matches('a,button,[role="button"]');
      const heading = /^H[1-6]$/.test(el.tagName);
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!own && !act && !heading) continue;
      if (!act && el.closest('a,button,[role="button"]')) continue;
      const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
      const key = text + '|' + Math.round(r.top);
      if (!text || text.length > 300 || seen.has(key)) continue;
      seen.add(key);
      const bg = cs.backgroundColor;
      out.push({
        t: text,
        tag: el.tagName.toLowerCase(),
        fs: parseFloat(cs.fontSize) || 0,
        fw: Number(cs.fontWeight) || 400,
        x: Math.round(r.left),
        y: Math.round(r.top + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
        act: act,
        filled: act && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent',
        nav: Boolean(el.closest(chrome)),
      });
    }
    return JSON.stringify({ v: 1, vh: vh, items: out });
  } catch (e) {
    return JSON.stringify({ v: 1, error: String(e && e.message || e) });
  }
})()`;

const probeItemSchema = z.object({
  t: z.string(),
  tag: z.string(),
  fs: z.number(),
  fw: z.number(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  act: z.boolean(),
  filled: z.boolean(),
  nav: z.boolean(),
});
export type ProbeItem = z.infer<typeof probeItemSchema>;

const probeSchema = z.object({ v: z.literal(1), vh: z.number().optional(), items: z.array(probeItemSchema).max(200).optional() });

/** Parses the probe's return value. Untrusted (it ran in a third-party page), so it is validated. */
export function parseProbe(value: unknown): ProbeItem[] | null {
  if (typeof value !== "string" || value.length > 200_000) return null;
  try {
    const parsed = probeSchema.safeParse(JSON.parse(value));
    return parsed.success && parsed.data.items ? parsed.data.items : null;
  } catch {
    return null;
  }
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const clean = (text: string) => text.replace(/(?<=\p{Ll}[.!?])(?=\p{Lu})/gu, " ").replace(/\s+/g, " ").trim();
/** Buttons often carry arrows or icons as text. */
const cleanCta = (text: string) => clean(text.replace(/[→↗›»➔➜⟶↘]+/g, " "));
const isWordy = (text: string) => /\p{L}{2,}/u.test(text) && (text.match(/\p{L}/gu)?.length ?? 0) >= text.replace(/\s/g, "").length * 0.5;

/** How far below the top a hero element may sit (px). */
const FIRST_SCREEN = 820;
const MIN_HEADLINE_PX = 24;

export function detectHero(items: ProbeItem[]): Hero | null {
  const visible = items
    .filter((item) => !item.nav && item.fs > 0 && item.y >= 0)
    .map((item) => ({ ...item, t: clean(item.t) }))
    .filter((item) => item.t !== "");
  const text = visible.filter((item) => !item.act);

  const candidates = text.filter((item) => item.y < FIRST_SCREEN && item.fs >= MIN_HEADLINE_PX && isWordy(item.t) && words(item.t) <= 30);
  if (candidates.length === 0) return null;

  const maxFs = Math.max(...candidates.map((item) => item.fs));
  const sameSize = (item: ProbeItem) => Math.abs(item.fs - maxFs) <= 1;
  const lines = candidates.filter(sameSize).sort((a, b) => a.y - b.y || a.x - b.x);

  // A headline set over several lines (or several spans) is one headline.
  const merged = [lines[0]];
  for (const line of lines.slice(1)) {
    const previous = merged[merged.length - 1];
    const contiguous = line.y - (previous.y + previous.h) <= maxFs * 0.9 && line.y >= previous.y;
    if (!contiguous) break;
    if (!merged.some((item) => item.t === line.t)) merged.push(line);
  }
  const top = merged[0].y;
  const bottom = Math.max(...merged.map((item) => item.y + item.h));
  const headline = clean(merged.map((item) => item.t).join(" "));
  const mergedText = new Set(merged.map((item) => item.t));

  // Other large text competing for attention makes the headline uncertain.
  const others = candidates.filter((item) => !mergedText.has(item.t) && item.t !== headline);
  const rivals = others.filter((item) => item.fs >= maxFs * 0.87);
  const secondFs = Math.max(0, ...text.filter((item) => item.y < FIRST_SCREEN && !mergedText.has(item.t)).map((item) => item.fs));
  const ratio = secondFs > 0 ? maxFs / secondFs : Infinity;
  const confidence: Hero["confidence"] = rivals.length > 0 ? "low" : ratio >= 1.4 ? "high" : ratio >= 1.15 ? "medium" : "low";

  const eyebrow =
    text
      .filter(
        (item) =>
          item.y < top &&
          item.y >= top - 170 &&
          item.fs < maxFs * 0.7 &&
          words(item.t) <= 14 &&
          isWordy(item.t) &&
          !mergedText.has(item.t),
      )
      .sort((a, b) => b.y - a.y)[0]?.t ?? null;

  const supporting =
    text
      .filter(
        (item) =>
          item.y >= bottom - 4 &&
          item.y <= bottom + 320 &&
          item.fs < maxFs &&
          item.fs >= 13 &&
          words(item.t) >= 6 &&
          !mergedText.has(item.t),
      )
      .sort((a, b) => a.y - b.y)[0]?.t ?? null;

  const ctas: Array<{ text: string; filled: boolean; y: number }> = [];
  for (const item of visible
    .filter((entry) => entry.act && entry.y >= top - 40 && entry.y <= bottom + 460)
    .sort((a, b) => a.y - b.y || a.x - b.x)) {
    const label = cleanCta(item.t);
    if (!label || label.length > 40 || words(label) > 6 || !/\p{L}/u.test(label)) continue;
    if (ctas.some((cta) => cta.text.toLowerCase() === label.toLowerCase())) continue;
    ctas.push({ text: label, filled: item.filled, y: item.y });
  }
  const primary = ctas.find((cta) => cta.filled) ?? ctas[0] ?? null;
  // A secondary call to action sits next to the primary one, not in a demo or widget further down.
  const secondary = primary ? (ctas.find((cta) => cta !== primary && Math.abs(cta.y - primary.y) <= 90) ?? null) : null;

  const semanticH1 = clean(items.find((item) => item.tag === "h1")?.t ?? "") || null;
  const notes: string[] = [];
  if (semanticH1 && semanticH1 !== headline) {
    notes.push(
      semanticH1 === eyebrow
        ? "Your page's H1 is the small line above the headline, not the headline itself."
        : "Your page's H1 is not the most prominent text in the hero.",
    );
  }
  if (confidence === "low") notes.push("Several lines are similarly prominent, so we can't be sure which one visitors read first.");

  const hero: Hero = {
    method: "rendered",
    confidence,
    eyebrow: eyebrow && eyebrow !== headline ? eyebrow.slice(0, 300) : null,
    headline: headline.slice(0, 300),
    supporting: supporting ? supporting.slice(0, 600) : null,
    primaryCta: primary?.text ?? null,
    secondaryCta: secondary?.text ?? null,
    semanticH1: semanticH1 ? semanticH1.slice(0, 300) : null,
    alternatives: [...new Set(rivals.map((item) => item.t.slice(0, 300)))].slice(0, 3),
    notes,
  };
  return heroSchema.parse(hero);
}

/**
 * Fallback from scraped Markdown. Deliberately low confidence: the first H1
 * may be an eyebrow, and calls to action can't be told apart from links.
 */
export function heroFromStructure(markdown: string): Hero | null {
  const lines = markdown.split("\n").map((line) => line.trim());
  const h1Index = lines.findIndex((line) => /^#\s+\S/.test(line));
  if (h1Index === -1) return null;
  const headline = clean(lines[h1Index].replace(/^#\s+/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, ""));
  if (!headline || headline.length > 300) return null;
  const supporting =
    lines
      .slice(h1Index + 1, h1Index + 12)
      .map((line) => clean(line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "")))
      .find((line) => !line.startsWith("#") && !line.startsWith("-") && !line.startsWith("[") && words(line) >= 6) ?? null;
  return heroSchema.parse({
    method: "structure",
    confidence: "low",
    eyebrow: null,
    headline,
    supporting: supporting && supporting.length <= 600 ? supporting : null,
    primaryCta: null,
    secondaryCta: null,
    semanticH1: headline,
    alternatives: [],
    notes: ["We couldn't measure the rendered page, so this is your first H1. It may not be the line visitors read first."],
  });
}
