/** Join class names, skipping falsy values. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** Id of the hero website input; "Get started" style CTAs focus it. */
export const PRIMARY_INPUT_ID = "website-url";

/** Anchor of the hero form, used as the no-JavaScript fallback target. */
export const START_ANCHOR = "start";
