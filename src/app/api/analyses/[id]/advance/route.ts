import { z } from "zod";
import type { AdvanceResponse } from "@/lib/analysis/types";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { advanceAnalysis } from "@/lib/server/pipeline/service";
import { getStore } from "@/lib/server/store";

/** One stage per request keeps each call well inside a serverless time limit. */
export const maxDuration = 60;

const bodySchema = z.object({ retry: z.boolean().optional() });

/** Runs the next pending stage (if any) and returns the updated analysis. */
export async function POST(request: Request, context: RouteContext<"/api/analyses/[id]/advance">) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const ownerHash = await currentOwnerHash();
    if (!z.uuid().safeParse(id).success || !ownerHash) throw new AppError("not_found");
    const body = bodySchema.safeParse(await readJson(request));

    const result = await advanceAnalysis({ store: getStore(), budgetMs: 55_000 }, id, ownerHash, {
      retry: body.success ? body.data.retry : false,
    });
    return json<AdvanceResponse>(result);
  } catch (error) {
    return errorResponse(error);
  }
}
