import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ErrorCode } from "@/lib/analysis/errors";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { toAppError } from "@/lib/server/app-error";
import { currentOwnerHash } from "@/lib/server/http";
import { getAnalysis, type PipelineDeps } from "@/lib/server/pipeline/service";
import { getStore } from "@/lib/server/store";
import { progressHref, workspaceGate } from "@/lib/workspace/sections";

export type WorkspaceLoad = { kind: "ok"; snapshot: AnalysisSnapshot } | { kind: "unavailable"; code: ErrorCode };

/**
 * Reads a persisted analysis for the current browser session. Read-only: it
 * never claims or runs a stage, so moving between workspace pages can't
 * start another analysis or call Firecrawl or the model.
 */
export async function readWorkspace(
  id: string,
  ownerHash: string | null,
  deps: Pick<PipelineDeps, "store"> = { store: getStore() },
): Promise<WorkspaceLoad> {
  if (!z.uuid().safeParse(id).success || !ownerHash) return { kind: "unavailable", code: "not_found" };
  try {
    return { kind: "ok", snapshot: await getAnalysis(deps, id, ownerHash) };
  } catch (error) {
    return { kind: "unavailable", code: toAppError(error).code };
  }
}

/** One owner-checked read per request, shared by the layout and the page. */
export const loadWorkspace = cache(async (id: string): Promise<WorkspaceLoad> => {
  return readWorkspace(id, await currentOwnerHash());
});

/**
 * For workspace pages: the snapshot when the workspace is open, null when the
 * analysis can't be read (the layout explains why), and a redirect to the
 * progress screen while the analysis is still running.
 */
export async function requireWorkspace(params: Promise<{ id: string }>): Promise<AnalysisSnapshot | null> {
  const { id } = await params;
  const load = await loadWorkspace(id);
  if (load.kind !== "ok") return null;
  if (workspaceGate(load.snapshot) !== "open") redirect(progressHref(id));
  return load.snapshot;
}
