import type { OpportunityPayload } from "@/lib/server/opportunity-access";
/** Only what the control needs, so server pages don't serialise the research itself. */
export type ResearchDeeperState = Pick<OpportunityPayload, "entitlement" | "workspace"> & { status: NonNullable<OpportunityPayload["research"]>["status"] | null };

export function researchDeeperState(payload: OpportunityPayload): ResearchDeeperState {
  return { entitlement: payload.entitlement, workspace: payload.workspace, status: payload.research?.status ?? null };
}
