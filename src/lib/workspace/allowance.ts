import type { Entitlement } from "@/lib/server/product-store";
import type { WorkspacePlanState } from "@/lib/server/opportunity-access";
import { credits } from "@/lib/workspace/format";

/**
 * What the owner may do with research in one workspace, for display only.
 * The server decides (claim_workspace_research); this mirrors its rules so
 * buttons and copy agree with what the server will allow.
 *
 * - Every active workspace includes one research run. Explorer accounts get
 *   one included run in total, Founder Pass one per workspace.
 * - Founder Pass research credits come from a shared pool. One credit runs
 *   fresh research for a workspace, at most once per workspace every 24
 *   hours. Browsing, switching workspaces and exporting never use one.
 *   (The server and database call these "refreshes".)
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
  const creditsLeft = credits(access.refreshesRemaining);
  const label = locked
    ? "Workspace locked"
    : access.founderPass
      ? includedAvailable ? `Included research ready · ${creditsLeft}` : `${creditsLeft} available`
      : includedAvailable ? "1 free research run" : "Free research run used";
  return { locked, includedAvailable, canStart: !locked && includedAvailable, canRefresh, refreshAt: cooling, label };
}
