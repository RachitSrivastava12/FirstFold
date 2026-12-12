import { after } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { startOpportunityResearch } from "@/lib/server/opportunities/pipeline";
import { callbackOrigin, driveAndChain, isLeased, isStalled } from "@/lib/server/opportunities/driver";
import { claimResearchAccess, refundFailedResearch } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { opportunityPayload } from "@/lib/server/opportunity-access";

export const maxDuration = 60;
const bodySchema = z.object({ action: z.enum(["start", "advance"]) });

async function context(route: RouteContext<"/api/analyses/[id]/opportunities">) {
  const { id } = await route.params;
  const owner = await currentOwnerHash();
  if (!z.uuid().safeParse(id).success || !owner) throw new AppError("not_found");
  const store = getStore();
  if (!await store.getForOwner(id, owner)) throw new AppError("not_found");
  return { id, owner, store };
}

/** Reads persisted state only. Never runs research. */
export async function GET(_request: Request, route: RouteContext<"/api/analyses/[id]/opportunities">) {
  try {
    const { id, owner, store } = await context(route);
    return json(await opportunityPayload(store, id, owner));
  } catch (error) { return errorResponse(error); }
}

/**
 * start: claims the free run or one credit (never twice for one analysis),
 *   creates the run and hands it to the server-side driver.
 * advance: nudges an existing run that no worker is holding. Free; it never
 *   starts a run. Both respond immediately; research continues on the server.
 */
export async function POST(request: Request, route: RouteContext<"/api/analyses/[id]/opportunities">) {
  let claimed = false;
  let details: Awaited<ReturnType<typeof context>> | null = null;
  try {
    assertSameOrigin(request);
    details = await context(route);
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new AppError("forbidden", "Invalid research action");
    const { id, owner, store } = details;
    const existing = await store.getResearch(id, "opportunities");
    if (body.data.action === "start") {
      if (!existing || existing.status === "failed") {
        if (existing?.status === "failed") await refundFailedResearch(id, owner);
        const access = await claimResearchAccess(id, owner);
        if (access === "exhausted") throw new AppError("upgrade_required", "You've used your research runs. Founder Pass adds five more, one per new analysis.");
        claimed = access === "free" || access === "credit";
        await startOpportunityResearch({ store }, id, owner);
      }
    } else if (!existing) {
      throw new AppError("forbidden", "Start research first");
    }
    const run = await store.getResearch(id, "opportunities");
    const now = Date.now();
    // Start always hands over; advance only when nothing is working on it.
    const shouldDrive = run && (run.status === "queued" || run.status === "running") && (body.data.action === "start" ? !isLeased(run, now) : isStalled(run, now));
    if (shouldDrive) {
      const origin = callbackOrigin(request);
      after(() => driveAndChain({ store, analysisId: id, owner, origin, hop: 0 }));
    }
    return json(await opportunityPayload(store, id, owner));
  } catch (error) {
    if (claimed && details) await refundFailedResearch(details.id, details.owner).catch(() => {});
    return errorResponse(error);
  }
}
