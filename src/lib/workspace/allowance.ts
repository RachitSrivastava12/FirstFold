import type { Entitlement } from "@/lib/server/product-store";
import type { WorkspacePlanState } from "@/lib/server/opportunity-access";

/**
 * What the owner may do with research in one workspace, for display only.
 * The server decides (claim_workspace_research); this mirrors its rules so
 * buttons and copy agree with what the server will allow.
 *
 * - Every active workspace includes one research run. Explorer accounts get
 *   one included run in total, Founder Pass one per workspace.
 * - Founder Pass refreshes come from a shared pool, at most one per
 *   workspace every 24 hours.
 * - A locked workspace (over the plan's workspace limit) stays readable.
 */
export type ResearchAllowance = {
  locked: boolean;
  includedAvailable: boolean;
  canStart: boolean;
  canRefresh: boolean;
  /** ISO time a refresh becomes possible again, when the cooldown applies. */
  refreshAt: string | null;
  label: string;
};

export function researchAllowance(access: Entitlement, workspace: WorkspacePlanState | null, now = Date.now()): ResearchAllowance {
  const locked = workspace ? !workspace.active : false;
  const includedAvailable = !(workspace?.includedRunUsed ?? false) && (access.founderPass || !access.freeResearchUsed);
  const cooling = workspace?.refreshAvailableAt && Date.parse(workspace.refreshAvailableAt) > now ? workspace.refreshAvailableAt : null;
  const canRefresh = !locked && access.founderPass && access.refreshesRemaining > 0 && !cooling;
  const refreshes = `${access.refreshesRemaining} ${access.refreshesRemaining === 1 ? "refresh" : "refreshes"} left`;
  const label = locked
    ? "Workspace locked"
    : access.founderPass
      ? includedAvailable ? `Included run ready · ${refreshes}` : refreshes
      : includedAvailable ? "1 included run" : "Included run used";
  return { locked, includedAvailable, canStart: !locked && includedAvailable, canRefresh, refreshAt: cooling, label };
}
