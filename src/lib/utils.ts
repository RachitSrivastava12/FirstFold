/** Join class names, skipping falsy values. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** Id of the hero website input; "Get started" style CTAs focus it. */
export const PRIMARY_INPUT_ID = "website-url";

/** Anchor of the hero form, used as the no-JavaScript fallback target. */
export const START_ANCHOR = "start";

/** Lower-cases a leading word for use mid-sentence ("Granular analytics" → "granular analytics"), leaving acronyms ("B2B", "API", "iOS") alone. */
export function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}
