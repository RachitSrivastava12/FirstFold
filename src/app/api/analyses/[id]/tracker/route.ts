import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, errorResponse, json, readJson, requireAccountOwner } from "@/lib/server/http";
import { opportunityResearchSchema, type Opportunity } from "@/lib/intelligence/opportunities";
import { entitlement, listTracked, saveTracked } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { researchAnalysisId } from "@/lib/server/research-home";
import { visibleOpportunityResult } from "@/lib/server/opportunity-access";

const entrySchema = z.object({ opportunityId: z.string().min(8).max(64), status: z.enum(["saved", "contacted", "replied", "conversation_booked", "customer", "dismissed"]), notes: z.string().max(2000), draft: z.string().max(1200) });

async function context(route: RouteContext<"/api/analyses/[id]/tracker">) {
  const { id } = await route.params;
  if (!z.uuid().safeParse(id).success) throw new AppError("not_found");
  // The tracker belongs to accounts.
  const owner = await requireAccountOwner();
  const store = getStore();
  if (!await store.getForOwner(id, owner)) throw new AppError("not_found");
  // The workspace's research analysis: re-reviewing the website must not hide earlier research or saved prospects.
  return { id: await researchAnalysisId(store, id, owner), owner, store };
}

/** The server's copy of what was saved, so a refresh never empties the tracker. Size-capped. */
function trackerSnapshot(opportunity: Opportunity): Record<string, unknown> {
  let copy: Opportunity = opportunity;
  for (const keep of [4, 2, 1]) {
    copy = { ...opportunity, evidence: opportunity.evidence.slice(0, keep) };
    if (JSON.stringify(copy).length < 18_000) break;
  }
  return copy as unknown as Record<string, unknown>;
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
    if (opportunity) return json({ entry: await saveTracked(id, owner, parsed.data, trackerSnapshot(opportunity)) });
    // A prospect saved before a refresh can still be updated from its stored copy.
    const saved = (await listTracked(id, owner)).find((item) => item.opportunityId === parsed.data.opportunityId && item.snapshot);
    if (!saved) throw new AppError("not_found", "Opportunity not available in this workspace");
    return json({ entry: await saveTracked(id, owner, parsed.data) });
  } catch (error) { return errorResponse(error); }
}
