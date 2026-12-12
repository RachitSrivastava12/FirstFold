/**
 * The analysis stages, in the order the founder sees them.
 *
 * `implemented` stages have a real backend operation behind them. The rest are
 * shown as "not yet available" and are never marked as running or completed.
 */
export const STAGE_IDS = [
  "read_website",
  "understand_product",
  "identify_customers",
  "research_market",
  "discover_opportunities",
  "prepare_transformation",
] as const;

export type StageId = (typeof STAGE_IDS)[number];

export type StageDefinition = {
  id: StageId;
  label: string;
  /** Shown while the stage is running. */
  activeLabel: string;
  implemented: boolean;
};

export const STAGES: readonly StageDefinition[] = [
  { id: "read_website", label: "Reading your website", activeLabel: "Reading your website", implemented: true },
  { id: "understand_product", label: "Understanding your product", activeLabel: "Understanding your product", implemented: true },
  { id: "identify_customers", label: "Identifying your ideal customers", activeLabel: "Identifying your ideal customers", implemented: true },
  { id: "research_market", label: "Researching your market", activeLabel: "Researching your market", implemented: false },
  { id: "discover_opportunities", label: "Discovering growth opportunities", activeLabel: "Discovering growth opportunities", implemented: false },
  { id: "prepare_transformation", label: "Preparing your website transformation", activeLabel: "Preparing your website transformation", implemented: false },
];

export const IMPLEMENTED_STAGE_IDS = STAGES.filter((stage) => stage.implemented).map((stage) => stage.id);

export type ImplementedStageId = "read_website" | "understand_product" | "identify_customers";

export function isImplementedStage(id: StageId): id is ImplementedStageId {
  return STAGES.some((stage) => stage.id === id && stage.implemented);
}

/** Stored per implemented stage. "unavailable" is a display-only status. */
export type StoredStageStatus = "pending" | "running" | "completed" | "failed";
export type StageStatus = StoredStageStatus | "unavailable";

export type AnalysisStatus = "queued" | "running" | "completed" | "failed";

/** How many times one stage may be attempted before retry is refused. */
export const MAX_STAGE_ATTEMPTS = 3;

/** A running stage whose lease has expired is treated as abandoned and may be re-claimed. */
export const STAGE_LEASE_SECONDS = 90;
