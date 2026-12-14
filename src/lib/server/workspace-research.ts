import { io } from "next/cache";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import type { WebsiteHints } from "@/components/workspace/opportunities/opportunity-experience";
import { isSignedIn, requireAccountOwner } from "@/lib/server/http";
import { NOTHING_RESTRICTED, opportunityPayload, type OpportunityPayload } from "@/lib/server/opportunity-access";
import { listTracked, NO_ENTITLEMENT, type TrackedOpportunity } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { researchAnalysisId } from "@/lib/server/research-home";

/**
 * One owner-scoped read of everything workspace pages show about research,
 * already projected for the owner's plan, so every page agrees on status,
 * credits and results.
 */
export async function loadResearchContext(snapshot: AnalysisSnapshot): Promise<{ payload: OpportunityPayload; tracked: TrackedOpportunity[]; hints: WebsiteHints; signedIn: boolean }> {
  // Research, market intelligence and the tracker belong to accounts; anonymous visitors see a sign-in prompt.
  const signedIn = await isSignedIn();
  const owner = signedIn ? await requireAccountOwner() : null;
  // Research status (a run's lease) is judged against the current time: never prerendered.
  await io();
  const store = getStore();
  // Research and the tracker live with the workspace's research analysis, which may be an earlier website review.
  const home = owner ? await researchAnalysisId(store, snapshot.id, owner) : snapshot.id;
  const [payload, tracked, founder] = await Promise.all([
    owner ? opportunityPayload(store, home, owner) : Promise.resolve<OpportunityPayload>({ research: null, entitlement: NO_ENTITLEMENT, workspace: null, restricted: NOTHING_RESTRICTED, hiddenCount: 0 }),
    owner ? listTracked(home, owner) : Promise.resolve([]),
    store.getFounderContext(home).catch(() => null),
  ]);
  const fix = snapshot.website?.fixes[0];
  return {
    signedIn,
    payload,
    tracked,
    hints: {
      productName: snapshot.profile?.productName.value ?? snapshot.domain,
      audience: snapshot.profile?.targetAudience.value ?? null,
      segments: (snapshot.customers?.segments ?? []).map((segment) => ({ name: segment.name, why: segment.whyTheyFit })),
      fix: fix ? { title: fix.title, suggestion: fix.suggestion } : null,
      customerType: founder?.customerType ?? null,
    },
  };
}
