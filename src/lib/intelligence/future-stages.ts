import type { StageId } from "@/lib/analysis/stages";
import type { CustomerInsights, LlmUsage, ProductProfile, WebsiteAssessment } from "@/lib/intelligence/schema";

/**
 * Contracts for the stages that come after the initial analysis. Nothing here
 * is implemented yet; it fixes the shape so later phases plug into the same
 * pipeline (claim → run → validate → persist) without reworking it.
 *
 * Every stage consumes the same shared context: the verified product profile
 * and customer insights produced in phase 2, plus the extracted sources.
 */

export type IntelligenceContext = {
  analysisId: string;
  websiteUrl: string;
  profile: ProductProfile;
  /** Null for analyses made before the website review existed. */
  website: WebsiteAssessment | null;
  customers: CustomerInsights | null;
  /** Citation keys and URLs of the extracted pages (content is loaded on demand). */
  sources: Array<{ key: string; url: string; pageType: string }>;
};

export type Entitlement = "free" | "premium";

export type StageResult<T> = {
  output: T;
  usage: LlmUsage[];
  /** External URLs consulted (e.g. Tavily results), kept for citations. */
  references: Array<{ url: string; title: string | null }>;
};

export interface IntelligenceStage<TOutput> {
  readonly id: StageId | FutureModuleId;
  /** Stages whose output must exist before this one runs. */
  readonly requires: ReadonlyArray<StageId | FutureModuleId>;
  readonly entitlement: Entitlement;
  /** Zod-validated, persisted output; must not fabricate facts it can't source. */
  run(context: IntelligenceContext, options: { deadline: number; signal?: AbortSignal }): Promise<StageResult<TOutput>>;
}

/** Modules planned beyond the six visible stages. */
export type FutureModuleId =
  | "customer_discovery"
  | "competitor_research"
  | "market_intelligence"
  | "product_recommendations"
  | "conversion_analysis"
  | "website_transformation"
  | "growth_roadmap";

export const FUTURE_MODULES: ReadonlyArray<{
  id: FutureModuleId;
  stage: StageId;
  entitlement: Entitlement;
  summary: string;
}> = [
  { id: "customer_discovery", stage: "identify_customers", entitlement: "premium", summary: "Find real companies matching each segment, with public buying signals (Tavily)." },
  { id: "competitor_research", stage: "research_market", entitlement: "free", summary: "Identify direct and indirect competitors and how they position." },
  { id: "market_intelligence", stage: "research_market", entitlement: "premium", summary: "Demand signals, trends and pricing benchmarks with cited sources." },
  { id: "product_recommendations", stage: "discover_opportunities", entitlement: "premium", summary: "Capability gaps customers ask for publicly." },
  { id: "conversion_analysis", stage: "discover_opportunities", entitlement: "free", summary: "What on the website is costing sign-ups, using the extracted pages." },
  { id: "website_transformation", stage: "prepare_transformation", entitlement: "premium", summary: "Rewritten hero, sections and calls to action for the strongest segment." },
  { id: "growth_roadmap", stage: "prepare_transformation", entitlement: "premium", summary: "A prioritised 30-day plan built from every stage above." },
];

/** Premium entitlements are enforced server-side in src/lib/server/opportunity-access.ts. */
export interface EntitlementChecker {
  has(analysisId: string, entitlement: Entitlement): Promise<boolean>;
}
