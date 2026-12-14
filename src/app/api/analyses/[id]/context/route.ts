import { z } from "zod";
import { founderContextSchema, type FounderContext } from "@/lib/intelligence/opportunities";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { getStore } from "@/lib/server/store";
import { researchAnalysisId } from "@/lib/server/research-home";

/**
 * The founder's corrections and preferences for an analysis they own:
 * target audience, competitors, exclusions, and capabilities the analysis
 * got wrong. Saved as-is (validated); the next research run uses them.
 * Never triggers research or any provider call.
 */

async function ownedAnalysis(context: RouteContext<"/api/analyses/[id]/context">) {
  const { id } = await context.params;
  const ownerHash = await currentOwnerHash();
  if (!z.uuid().safeParse(id).success || !ownerHash) throw new AppError("not_found");
  const store = getStore();
  const record = await store.getForOwner(id, ownerHash);
  if (!record) throw new AppError("not_found");
  // Corrections belong with the research they steer.
  return { id: await researchAnalysisId(store, id, ownerHash), store };
}

export async function GET(_request: Request, context: RouteContext<"/api/analyses/[id]/context">) {
  try {
    const { id, store } = await ownedAnalysis(context);
    return json<{ context: FounderContext | null }>({ context: await store.getFounderContext(id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, context: RouteContext<"/api/analyses/[id]/context">) {
  try {
    assertSameOrigin(request);
    const { id, store } = await ownedAnalysis(context);
    // The research focus is set only by a research run that was claimed (opportunities route), never here.
    const parsed = founderContextSchema.omit({ updatedAt: true, researchFocus: true }).safeParse(await readJson(request, 8_192));
    if (!parsed.success) throw new AppError("forbidden", "invalid founder context");
    const current = await store.getFounderContext(id);
    await store.saveFounderContext(id, { ...parsed.data, researchFocus: current?.researchFocus });
    return json<{ context: FounderContext | null }>({ context: await store.getFounderContext(id) });
  } catch (error) {
    return errorResponse(error);
  }
}
