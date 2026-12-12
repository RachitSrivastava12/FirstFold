import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { currentOwnerHash, errorResponse, json } from "@/lib/server/http";
import { getAnalysis } from "@/lib/server/pipeline/service";
import { getStore } from "@/lib/server/store";

/** Current state of an analysis. Only its owner (by session cookie) can read it. */
export async function GET(_request: Request, context: RouteContext<"/api/analyses/[id]">) {
  try {
    const { id } = await context.params;
    const ownerHash = await currentOwnerHash();
    // Unknown, malformed and someone-else's IDs all look identical from outside.
    if (!z.uuid().safeParse(id).success || !ownerHash) throw new AppError("not_found");
    return json(await getAnalysis({ store: getStore() }, id, ownerHash));
  } catch (error) {
    return errorResponse(error);
  }
}
