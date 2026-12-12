import { z } from "zod";
import type { ResearchView } from "@/lib/intelligence/prospects";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { advanceProspectResearch, startProspectResearch } from "@/lib/server/research/runner";
import { getStore } from "@/lib/server/store";

/** One research step per request keeps each call inside a serverless time limit. */
export const maxDuration = 60;

const bodySchema = z.object({ action: z.enum(["start", "advance"]) });

/**
 * Prospect research for an analysis the caller owns.
 * - start: begins research (or restarts a failed run). Rate limited per session and per day.
 * - advance: runs the next step of a run that was already started. Never starts one.
 */
export async function POST(request: Request, context: RouteContext<"/api/analyses/[id]/research">) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const ownerHash = await currentOwnerHash();
    if (!z.uuid().safeParse(id).success || !ownerHash) throw new AppError("not_found");
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new AppError("forbidden", "invalid research action");

    const deps = { store: getStore(), deadline: Date.now() + 55_000 };
    const research =
      body.data.action === "start"
        ? await startProspectResearch(deps, id, ownerHash)
        : await advanceProspectResearch(deps, id, ownerHash);
    return json<{ research: ResearchView | null }>({ research });
  } catch (error) {
    return errorResponse(error);
  }
}
