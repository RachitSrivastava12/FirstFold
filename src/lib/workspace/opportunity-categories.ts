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
  customers: "Potential customers",
  demand: "Active demand",
  communities: "Communities",
  partners: "Distribution partners",
};

export const CATEGORY_HINTS: Record<Category, string> = {
  customers: "Organisations whose own pages show a workflow your product improves. A workflow is not buying intent.",
  demand: "People describing the problem in public, in their own words.",
  communities: "Places your buyers gather. Take part on their terms; they are not customers.",
  partners: "Directories, publications, marketplaces and integrations with a verified way in.",
};

export function categoryOf(item: Pick<Opportunity, "track" | "channel">): Category {
  if (item.track === "customers") return "customers";
  if (item.track === "demand") return "demand";
  return item.channel?.type === "community" ? "communities" : "partners";
}

/** Categories worth a tab: those this research searched, plus any with results. */
export function visibleCategories(result: Pick<OpportunityResearch, "opportunities" | "metrics">, archetype: ProductArchetype | null): Category[] {
  const searched = new Set(Object.keys(result.metrics.byTrack));
  const individuals = archetype === "consumer_app" || archetype === "prosumer_tool";
  return CATEGORIES.filter((category) => {
    if (result.opportunities.some((item) => categoryOf(item) === category)) return true;
    if (category === "customers") return searched.has("customers") && !individuals;
    if (category === "demand") return searched.has("demand");
    return searched.has("distribution");
  });
}

/** Why a category is empty, in words that don't blame the founder. */
export function emptyReason(category: Category, archetype: ProductArchetype | null): string {
  if (category === "customers" && (archetype === "consumer_app" || archetype === "prosumer_tool")) {
    return "Your buyers are individuals, so FirstFold doesn't profile people as accounts. Look at demand and communities instead.";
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
