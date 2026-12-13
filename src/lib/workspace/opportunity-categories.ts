import type { Opportunity, OpportunityResearch, ProductArchetype } from "@/lib/intelligence/opportunities";

/**
 * How the founder sees research: four categories built from the three
 * research tracks. Distribution splits into communities (places to take
 * part) and partners (directories, newsletters, marketplaces, integrations).
 * A community is never a customer, and is never shown as one.
 */
export const CATEGORIES = ["customers", "demand", "communities", "partners"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  customers: "Named prospects",
  demand: "Active demand",
  communities: "Communities",
  partners: "Distribution partners",
};

export const CATEGORY_HINTS: Record<Category, string> = {
  customers: "People and organisations whose own pages show they do the workflow your product improves. A fit, not buying intent.",
  demand: "Named people asking for a solution or describing the problem in public, in their own words.",
  communities: "Places your buyers gather. Take part on their terms; they are not customers.",
  partners: "Directories, publications, marketplaces and integrations with a verified way in.",
};

export function categoryOf(item: Pick<Opportunity, "track" | "channel">): Category {
  if (item.track === "customers") return "customers";
  if (item.track === "demand") return "demand";
  return item.channel?.type === "community" ? "communities" : "partners";
}

/** Categories worth a tab: those this research searched, plus any with results. */
export function visibleCategories(result: Pick<OpportunityResearch, "opportunities" | "metrics">): Category[] {
  const searched = new Set(Object.keys(result.metrics.byTrack));
  return CATEGORIES.filter((category) => {
    if (result.opportunities.some((item) => categoryOf(item) === category)) return true;
    if (category === "customers") return searched.has("customers");
    if (category === "demand") return searched.has("demand");
    return searched.has("distribution");
  });
}

/** Why a category is empty, in words that don't blame the founder. */
export function emptyReason(category: Category, archetype: ProductArchetype | null): string {
  if (category === "customers" && (archetype === "consumer_app" || archetype === "prosumer_tool")) {
    return "No individual’s own site or post showed the workflow clearly enough, with their name on it, to recommend reaching out. That is a finding, not an error.";
  }
  if (category === "demand") return "No public discussion met the evidence bar: recent, unresolved, and a problem your product actually addresses. That is a finding, not an error.";
  if (category === "customers") return "No organisation's own pages showed the workflow clearly enough to recommend contacting them.";
  if (category === "communities") return "No community with visible rules and a relevant audience was verified in this run.";
  return "No directory, publication or partner with a verified way in was found in this run.";
}

export function countBy(opportunities: Opportunity[]): Record<Category, number> {
  const counts: Record<Category, number> = { customers: 0, demand: 0, communities: 0, partners: 0 };
  for (const item of opportunities) counts[categoryOf(item)] += 1;
  return counts;
}

/** Research stages the founder sees, each tied to a real backend phase. */
export const RESEARCH_STAGES = [
  { id: "understand", label: "Understanding your product and who buys it", phases: ["strategy"] },
  { id: "competitors", label: "Checking competitors and their pricing", phases: ["competitors"] },
  { id: "discover", label: "Discovering relevant sources", phases: ["plan", "search"] },
  { id: "verify", label: "Reading and verifying opportunities", phases: ["triage", "read", "assess"] },
  { id: "recommend", label: "Preparing recommendations", phases: ["market"] },
] as const;

const PHASE_ORDER = ["strategy", "competitors", "plan", "search", "triage", "read", "assess", "market", "done"] as const;

export function stageStatus(phase: string, stage: (typeof RESEARCH_STAGES)[number]): "done" | "active" | "pending" {
  const current = PHASE_ORDER.indexOf(phase as (typeof PHASE_ORDER)[number]);
  const indexes = stage.phases.map((item) => PHASE_ORDER.indexOf(item));
  if (current > Math.max(...indexes)) return "done";
  if (indexes.includes(current)) return "active";
  return "pending";
}

/** Generic steps stored by research made before steps were prospect-specific. */
const LEGACY_STEPS = new Set([
  "Check that the published route accepts product suggestions, then ask whether this workflow is a current problem.",
  "Find an appropriate business contact route and check whether this workflow is a current problem.",
]);

/** The next step to show; older results get a shorter wording of their generic step. */
export function nextStep(item: Pick<Opportunity, "action">): string {
  if (!LEGACY_STEPS.has(item.action.summary)) return item.action.summary;
  return item.action.summary.startsWith("Find") ? "Find a contact route on their site, then ask how they handle this today." : "Ask how they handle this workflow today, using the contact route on their site.";
}

/**
 * Fit and intent in plain words, kept apart: how well they match, and what
 * (if anything) they asked for. Never implies a fit is buying intent.
 */
export function fitAndIntent(item: Opportunity): { fit: string; intent: string; tone: "asked" | "fit" | "channel" } {
  if (item.track === "customers") {
    return { fit: item.label === "strong_fit" ? "Strong fit" : "Plausible fit", intent: "Hasn’t asked for this", tone: "fit" };
  }
  if (item.track === "demand") {
    const competitor = item.demand?.competitor;
    const signal = item.demand?.signal;
    const asked = signal === "explicit_evaluation" ? "Asking for a solution"
      : signal === "alternative_seeking" ? (competitor ? `Wants an alternative to ${competitor}` : "Looking for an alternative")
      : signal === "competitor_dissatisfaction" ? (competitor ? `Unhappy with ${competitor}` : "Unhappy with a current tool")
      : "Described the problem";
    return { fit: item.compatibility === "direct" ? "Direct fit" : "Partial fit", intent: item.demand?.buyingIntent === "stated" ? `${asked} · mentions budget` : asked, tone: "asked" };
  }
  return { fit: item.label === "ready_to_pursue" ? "Clear way in" : "Check the rules first", intent: categoryOf(item) === "communities" ? "Community, not a buyer" : "Channel, not a buyer", tone: "channel" };
}
