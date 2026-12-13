/**
 * Guards against conclusions the evidence can't support.
 *
 * A company's own website can show that a feature exists or that the company
 * claims a benefit. It cannot show that the feature is unique, that customers
 * want it, that it beats competitors, or that a button works. Prompts ask the
 * model not to say those things; this module enforces it on every piece of
 * generated text before it is stored:
 *
 * - Intensified differentiator language ("massive differentiator", "rare and
 *   powerful differentiator") is rewritten to "potential differentiator".
 * - Sentences asserting market superiority, uniqueness, customer demand or a
 *   predicted win are dropped unless they are attributed to the company
 *   ("SendURL says it is the only…").
 * - Sentences claiming a call to action works are dropped: nothing was clicked.
 */

const DIFFERENTIATOR =
  /\b(?:(?:a|an|the|its|their)\s+)?(?:(?:truly|really|very|genuinely|potentially)\s+)?(?:massive|huge|major|big|key|clear|strong|powerful|rare|unique|significant|standout|real|true|critical|crucial|compelling|killer|game[- ]changing|decisive|important|notable|meaningful|core|primary|main|biggest|strongest)(?:\s*(?:,|and)\s*(?:(?:truly|really|very)\s+)?(?:massive|huge|major|big|key|clear|strong|powerful|rare|unique|significant|standout|real|true|critical|crucial|compelling|killer|decisive|important|notable|meaningful))*\s+(?:competitive\s+)?(differentiators?|advantages?|edge|moat|selling points?)\b/gi;

const SUPERLATIVE_TERMS =
  /\b(?:best[- ]in[- ]class|industry[- ]leading|market[- ]leading|category[- ]leading|unmatched|unrivall?ed|unparalleled|second to none|world[- ]class|game[- ]chang(?:er|ing)|revolutionary|cutting[- ]edge|state[- ]of[- ]the[- ]art)\b/i;

const UNSUPPORTED_SENTENCE: RegExp[] = [
  // Predictions of winning.
  /\bwill\s+(?:win|dominate|beat|outperform|crush|capture|own|steal|convert|attract|win over)\b/i,
  /\b(?:is|are)\s+what\s+will\b/i,
  /\b(?:guarantees?|ensures?)\s+(?:success|growth|conversions?|adoption|sales)\b/i,
  // Market uniqueness and competitor comparisons.
  /\b(?:the only|no other|nobody else|no one else|first and only)\b/i,
  /\bunlike\s+(?:any|all|most|other|its)\s+(?:other\s+)?(?:competitors?|tools?|products?|alternatives?|rivals?|platforms?|services?)\b/i,
  /\b(?:competitors|rivals|alternatives|other tools)\s+(?:lack|don't|do not|can't|cannot|fail to|rarely|seldom)\b/i,
  /\b(?:rare|uncommon|unusual)\s+(?:in|among|for)\s+(?:the|this|its)\s+(?:market|space|category|industry)\b/i,
  /\b(?:is|are)\s+(?:truly\s+|genuinely\s+)?unique\b/i,
  /\bsets?\s+(?:it|them|the product)\s+apart\s+from\s+(?:all|every|any|most)\b/i,
  // Claims about demand or what customers want.
  /\b(?:customers|users|developers|marketers|buyers|teams|founders|everyone|people)\s+(?:love|want|demand|crave|are desperate for|are clamou?ring for|are asking for)\b/i,
  /\b(?:huge|massive|strong|growing|enormous|high)\s+demand\b/i,
  // Comparisons with competitors nobody has measured.
  /\b(?:more|better|faster|cheaper|easier|cleaner|simpler|smarter|safer|superior)\b[^.!?]{0,60}\bthan\b[^.!?]{0,40}\b(?:legacy|other|traditional|existing|older|competitors?|competing|alternatives?|incumbents?|providers?|vendors?|tools?|solutions?)\b/i,
  SUPERLATIVE_TERMS,
];

/** Flattery and fake familiarity, which make outreach read as automated. */
export const FLATTERY = /\b(?:incredibly|amazing|impressive|fantastic|love (?:your|what you)|big fan|huge fan|I've been following|I have been following|really enjoyed)\b/i;

/** Attribution makes a statement a reported claim rather than our conclusion. */
const ATTRIBUTED =
  /\b(?:says|say|claims?|claimed|states?|stated|describes (?:itself|it|its)|calls (?:itself|it)|positions (?:itself|it)|markets (?:itself|it)|according to|the (?:site|website|page|homepage|company) (?:says|claims|states|describes|calls))\b/i;

/** Statements that a call to action functions, which we never test. */
const CTA_FUNCTION =
  /\b(?:cta|ctas|calls? to action|buttons?|links?|sign[- ]?up|signup|form)\b[^.]*\b(?:works?|working|functional|functions?|functioning|leads? (?:straight |directly )?to|takes (?:you|visitors|users) (?:straight |directly )?to|is broken|are broken|loads?)\b/i;

/**
 * Splits at sentence ends only: punctuation followed by a space and a new
 * sentence's first character. Lossless, so "Add a 'Why Ratel?' section",
 * "(e.g., 'Free')", "ratel.sh" and "$9.99" stay whole. (An earlier pattern
 * silently dropped any text before such punctuation.)
 */
export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?]["'”’)]?)\s+(?=["'“‘(]?[A-Z0-9])/).map((sentence) => sentence.trim()).filter(Boolean);
}

export type GuardResult = { text: string; changed: boolean; dropped: string[] };

export type GuardOptions = {
  /** Also drop statements that a call to action works. */
  cta?: boolean;
};

/** Returns the text with unsupported conclusions removed or softened. */
export function guardClaims(input: string, options: GuardOptions = {}): GuardResult {
  if (!input.trim()) return { text: input.trim(), changed: false, dropped: [] };
  const softened = input.replace(DIFFERENTIATOR, (match, noun: string) => {
    const article = /^(a|an)\s/i.test(match) ? "a " : /^(the|its|their)\s/i.exec(match)?.[0] ?? "";
    return `${article}potential ${noun.toLowerCase()}`;
  });

  const dropped: string[] = [];
  const kept = splitSentences(softened).filter((sentence) => {
    const unsupported = UNSUPPORTED_SENTENCE.some((pattern) => pattern.test(sentence)) && !ATTRIBUTED.test(sentence);
    const ctaClaim = options.cta === true && CTA_FUNCTION.test(sentence);
    if (unsupported || ctaClaim) dropped.push(sentence);
    return !(unsupported || ctaClaim);
  });

  const text = kept.join(" ").replace(/\s+/g, " ").trim();
  return { text, changed: text !== input.trim(), dropped };
}

/** Collects every intervention, for logging and tests. */
export class ClaimLedger {
  readonly interventions: Array<{ field: string; dropped: string[] }> = [];

  /** Guards one field. Returns "" when nothing supportable is left. */
  text(field: string, value: string, options?: GuardOptions): string {
    const result = guardClaims(value, options);
    if (result.changed) this.interventions.push({ field, dropped: result.dropped });
    return result.text;
  }

  list(field: string, values: string[], options?: GuardOptions): string[] {
    return values.map((value, index) => this.text(`${field}[${index}]`, value, options)).filter(Boolean);
  }

  get count(): number {
    return this.interventions.length;
  }
}
