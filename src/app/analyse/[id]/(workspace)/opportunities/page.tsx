import { OpportunityExperience } from "@/components/workspace/opportunities/opportunity-experience";
import { Suspense } from "react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { currentOwnerHash } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { toOpportunityView } from "@/lib/server/opportunities/pipeline";

export default function Page({ params, searchParams }: PageProps<"/analyse/[id]/opportunities">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} searchParams={searchParams} /></Suspense>;
}

async function Content({ params, searchParams }: PageProps<"/analyse/[id]/opportunities">) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const owner = await currentOwnerHash();
  const paid = owner ? await entitlement(owner) : { founderPass: false, credits: 0, freeResearchUsed: false };
  const run = await getStore().getResearch(snapshot.id, "opportunities");
  const view = run ? toOpportunityView(run) : null;
  const research = view?.result && !paid.founderPass ? { ...view, result: { ...view.result, competitors: [], opportunities: view.result.opportunities.slice(0, 2).map((item) => ({ ...item, account: item.account ? { ...item.account, contactRoute: null, outreachAngle: null } : null, messageDraft: null })) } } : view;
  const cancelled = (await searchParams).checkout === "cancelled";
  return <><WorkspaceHeader slug="opportunities" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain}/><OpportunityExperience analysisId={snapshot.id} initial={{ research, entitlement: paid }} checkoutCancelled={cancelled}/></>;
}
