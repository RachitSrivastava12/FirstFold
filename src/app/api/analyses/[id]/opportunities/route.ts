import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { advanceOpportunityResearch, startOpportunityResearch, toOpportunityView } from "@/lib/server/opportunities/pipeline";
import { claimResearchAccess, entitlement, refundFailedResearch } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";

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

async function visible(id: string, owner: string, store: ReturnType<typeof getStore>) {
  const run = await store.getResearch(id, "opportunities");
  if (!run) return null;
  const view = toOpportunityView(run);
  const access = await entitlement(owner);
  if (access.founderPass || !view.result) return view;
  // Free preview carries real evidence, but no contact routes or drafts.
  return { ...view, result: { ...view.result, competitors: [], opportunities: view.result.opportunities.slice(0, 2).map((item) => ({ ...item, account: item.account ? { ...item.account, contactRoute: null, outreachAngle: null } : null, messageDraft: null })) } };
}

export async function GET(_request: Request, route: RouteContext<"/api/analyses/[id]/opportunities">) {
  try {
    const { id, owner, store } = await context(route);
    return json({ research: await visible(id, owner, store), entitlement: await entitlement(owner) });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request, route: RouteContext<"/api/analyses/[id]/opportunities">) {
  let claimed = false;
  let details: Awaited<ReturnType<typeof context>> | null = null;
  try {
    assertSameOrigin(request);
    details = await context(route);
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new AppError("forbidden", "Invalid research action");
    const { id, owner, store } = details;
    if (body.data.action === "start") {
      const existing = await store.getResearch(id, "opportunities");
      if (!existing || existing.status === "failed") {
        if (existing?.status === "failed") await refundFailedResearch(id, owner);
        const access = await claimResearchAccess(id, owner);
        if (access === "exhausted") throw new AppError("budget_exceeded", "Your research credits are used. Founder Pass adds five more runs.");
        claimed = access === "free" || access === "credit";
      }
      await startOpportunityResearch({ store }, id, owner);
    } else {
      const existing = await store.getResearch(id, "opportunities");
      if (!existing) throw new AppError("forbidden", "Start research first");
      await advanceOpportunityResearch({ store, deadline: Date.now() + 55_000 }, id, owner);
    }
    const run = await store.getResearch(id, "opportunities");
    if (run?.status === "failed") await refundFailedResearch(id, owner);
    return json({ research: await visible(id, owner, store), entitlement: await entitlement(owner) });
  } catch (error) {
    if (claimed && details) await refundFailedResearch(details.id, details.owner).catch(() => {});
    return errorResponse(error);
  }
}
