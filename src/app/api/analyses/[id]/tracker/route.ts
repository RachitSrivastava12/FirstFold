import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, currentOwnerHash, errorResponse, json, readJson } from "@/lib/server/http";
import { opportunityResearchSchema } from "@/lib/intelligence/opportunities";
import { entitlement, listTracked, saveTracked } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { visibleOpportunityResult } from "@/lib/server/opportunity-access";

const entrySchema = z.object({ opportunityId: z.string().min(8).max(64), status: z.enum(["saved", "contacted", "replied", "conversation_booked", "customer", "dismissed"]), notes: z.string().max(2000), draft: z.string().max(1200) });

async function context(route: RouteContext<"/api/analyses/[id]/tracker">) {
  const { id } = await route.params;
  const owner = await currentOwnerHash();
  if (!z.uuid().safeParse(id).success || !owner) throw new AppError("not_found");
  const store = getStore();
  if (!await store.getForOwner(id, owner)) throw new AppError("not_found");
  return { id, owner, store };
}

export async function GET(_request: Request, route: RouteContext<"/api/analyses/[id]/tracker">) {
  try { const { id, owner } = await context(route); return json({ entries: await listTracked(id, owner) }); }
  catch (error) { return errorResponse(error); }
}

export async function PUT(request: Request, route: RouteContext<"/api/analyses/[id]/tracker">) {
  try {
    assertSameOrigin(request);
    const { id, owner, store } = await context(route);
    const parsed = entrySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("forbidden", "Invalid tracker entry");
    const run = await store.getResearch(id, "opportunities");
    const result = opportunityResearchSchema.safeParse(run?.result);
    const paid = (await entitlement(owner)).founderPass;
    const opportunity = result.success ? visibleOpportunityResult(result.data, paid).opportunities.find((item) => item.id === parsed.data.opportunityId) : null;
    if (!opportunity) throw new AppError("not_found", "Opportunity not available in this workspace");
    return json({ entry: await saveTracked(id, owner, parsed.data) });
  } catch (error) { return errorResponse(error); }
}
