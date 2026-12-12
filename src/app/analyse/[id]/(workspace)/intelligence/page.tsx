import { Suspense } from "react";
import { MarketIntelligence } from "@/components/workspace/market/market-intelligence";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { loadResearchContext } from "@/lib/server/workspace-research";

export default function Page({ params }: PageProps<"/analyse/[id]/intelligence">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/intelligence">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const { payload, hints } = await loadResearchContext(snapshot);
  const profile = snapshot.profile;
  return (
    <>
      <WorkspaceHeader slug="intelligence" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
      <MarketIntelligence
        analysisId={snapshot.id}
        payload={payload}
        hints={hints}
        ownPricing={profile?.pricing.value ?? null}
        fallback={{ segments: profile?.underservedUseCases ?? [], experiments: profile?.positioningExperiments ?? [] }}
      />
    </>
  );
}
