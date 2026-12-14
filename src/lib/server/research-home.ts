import { researchHomeFromIndex, workspaceAnalysisIds } from "@/lib/server/product-store";
import type { AnalysisStore } from "@/lib/server/store/types";

/**
 * Which analysis holds a workspace's research and tracker.
 *
 * Research runs, research access (the charge) and saved prospects are stored
 * against the analysis they were made on. Reviewing the same website again
 * creates a new analysis in the same workspace, and workspace pages open the
 * newest one, which has no research of its own. Reading research by the
 * page's analysis id then shows "research not started", an empty tracker and
 * an upgrade prompt even though the work exists.
 *
 * So every read and write of research and the tracker goes through here:
 * - the analysis itself, if it has an opportunities run;
 * - otherwise the newest analysis of the same owner's workspace that has one;
 * - otherwise the analysis itself (no research yet; a start creates it here).
 *
 * Read-only: it never starts, restarts or charges research. Owner-scoped:
 * analyses of other accounts are never considered. Callers must already have
 * checked that `analysisId` belongs to `owner`.
 */
export async function researchAnalysisId(store: AnalysisStore, analysisId: string, owner: string): Promise<string> {
  // With Supabase: one owner-scoped index query, no research payloads.
  const indexed = await researchHomeFromIndex(analysisId, owner);
  if (indexed !== undefined) return indexed;
  // In-memory store (local development, tests): ask the store directly.
  if (await store.getResearch(analysisId, "opportunities")) return analysisId;
  const siblings = await workspaceAnalysisIds(analysisId, owner);
  for (const id of siblings) {
    if (id === analysisId) continue;
    if (await store.getResearch(id, "opportunities").catch(() => null)) return id;
  }
  return analysisId;
}
