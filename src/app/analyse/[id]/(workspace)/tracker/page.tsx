import { TrackerExperience } from "@/components/workspace/tracker/tracker-experience";
import { Suspense } from "react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { currentOwnerHash } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { toOpportunityView } from "@/lib/server/opportunities/pipeline";

export default function Page({ params }: PageProps<"/analyse/[id]/tracker">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/tracker">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const owner = await currentOwnerHash();
  const paid = owner ? (await entitlement(owner)).founderPass : false;
  const run = paid ? await getStore().getResearch(snapshot.id, "opportunities") : null;
  const opportunities = run ? toOpportunityView(run).result?.opportunities ?? [] : [];
  return <><WorkspaceHeader slug="tracker" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain}/>{paid ? <TrackerExperience analysisId={snapshot.id} opportunities={opportunities}/> : <div className="workspace-container py-8"><section className="rounded-2xl border border-sand-deep bg-white p-7"><h2 className="font-display text-2xl font-bold">Save the opportunities worth pursuing.</h2><p className="my-3 text-sm text-muted">Founder Pass unlocks a focused tracker, notes and editable outreach drafts.</p><UpgradeButton analysisId={snapshot.id}/></section></div>}</>;
}
