import { after } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { assertSameOrigin, errorResponse, json, readJson, requireAccountOwner } from "@/lib/server/http";
import { startOpportunityResearch } from "@/lib/server/opportunities/pipeline";
import { callbackOrigin, driveAndChain, isLeased, isStalled } from "@/lib/server/opportunities/driver";
import { claimResearch, refundResearch } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { researchAnalysisId } from "@/lib/server/research-home";
import { opportunityPayload } from "@/lib/server/opportunity-access";
import { researchFocusSchema } from "@/lib/intelligence/opportunities";

export const maxDuration = 60;
const bodySchema = z.object({
  action: z.enum(["start", "refresh", "advance"]),
  /** "Research deeper": what this run should concentrate on. Saved with the founder context, used by planning. */
  focus: researchFocusSchema.omit({ setAt: true }).optional(),
});

async function context(route: RouteContext<"/api/analyses/[id]/opportunities">) {
  const { id } = await route.params;
  if (!z.uuid().safeParse(id).success) throw new AppError("not_found");
  // Research belongs to accounts: anonymous visitors get the website review only.
  const owner = await requireAccountOwner();
  const store = getStore();
  if (!await store.getForOwner(id, owner)) throw new AppError("not_found");
  // The workspace's research analysis: re-reviewing the website must not hide earlier research or saved prospects.
  return { id: await researchAnalysisId(store, id, owner), owner, store };
}

/** Reads persisted state only. Never runs research. */
export async function GET(_request: Request, route: RouteContext<"/api/analyses/[id]/opportunities">) {
  try {
    const { id, owner, store } = await context(route);
    return json(await opportunityPayload(store, id, owner));
  } catch (error) { return errorResponse(error); }
}

/**
 * start: charges the workspace's included run (never twice for one analysis),
 *   creates the run and hands it to the server-side driver.
 * refresh: Founder Pass only. Spends one pooled refresh (at most one per
 *   workspace per 24 hours) and restarts a finished run.
 * advance: nudges an existing run that no worker is holding. Free; it never
 *   starts a run. All respond immediately; research continues on the server.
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
    const action = body.data.action;
    if (action === "start" || action === "refresh") {
      const refreshing = action === "refresh" && existing?.status === "completed";
      if (refreshing || !existing || existing.status === "failed") {
        if (existing?.status === "failed") await refundResearch(id, owner);
        const access = await claimResearch(id, owner, refreshing);
        if (access === "exhausted") throw new AppError("upgrade_required", refreshing ? "You've used all your research credits. Your existing results stay available." : "Explorer includes one free research run. Founder Pass adds five workspaces, each with an included run, plus ten research credits.");
        if (access === "cooldown") throw new AppError("refresh_cooldown");
        if (access === "locked") throw new AppError("workspace_locked");
        if (access === "denied") throw new AppError("forbidden", "The analysis isn't finished");
        claimed = access === "included" || access === "refresh";
        // Only a run that was just claimed records its focus. "Research deeper" always sends one (empty clears
        // the last); a plain retry sends none and keeps the focus of the run it retries.
        if (claimed && body.data.focus) {
          const current = await store.getFounderContext(id);
          const focus = body.data.focus.objective || body.data.focus.areas.length ? { ...body.data.focus, setAt: new Date().toISOString() } : undefined;
          if (focus || current?.researchFocus) {
            await store.saveFounderContext(id, { competitors: [], excludedIndustries: [], notSupported: [], extraCapabilities: [], ...current, researchFocus: focus });
          }
        }
        if (refreshing) {
          if (!await store.restartResearch(id, "opportunities")) throw new AppError("forbidden", "Research is already running");
        } else {
          await startOpportunityResearch({ store }, id, owner);
        }
      }
    } else if (!existing) {
      throw new AppError("forbidden", "Start research first");
    }
    const run = await store.getResearch(id, "opportunities");
    const now = Date.now();
    // Start always hands over; advance only when nothing is working on it.
    const shouldDrive = run && (run.status === "queued" || run.status === "running") && (body.data.action === "advance" ? isStalled(run, now) : !isLeased(run, now));
    if (shouldDrive) {
      const origin = callbackOrigin(request);
      after(() => driveAndChain({ store, analysisId: id, owner, origin, hop: 0 }));
    }
    return json(await opportunityPayload(store, id, owner));
  } catch (error) {
    if (claimed && details) await refundResearch(details.id, details.owner).catch(() => {});
    return errorResponse(error);
  }
}
