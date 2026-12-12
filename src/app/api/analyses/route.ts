import { z } from "zod";
import type { CreateAnalysisResponse } from "@/lib/analysis/types";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, clientIp, ensureOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { createAnalysis } from "@/lib/server/pipeline/service";
import { hashIp } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

const bodySchema = z.object({ url: z.string().max(2048) });

/** Starts an analysis (or reopens a recent one for the same URL). No account needed. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new AppError("invalid_url", "Enter your website address.");

    const store = getStore();
    const ownerHash = await ensureOwnerHash();
    const result = await createAnalysis(
      { store },
      { url: body.data.url, ownerHash, ipHash: hashIp(clientIp(request)) },
    );
    return json<CreateAnalysisResponse>({ analysisId: result.id, reused: result.reused }, result.reused ? 200 : 201);
  } catch (error) {
    return errorResponse(error);
  }
}
