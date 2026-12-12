import { Suspense } from "react";
import { TrackerExperience } from "@/components/workspace/tracker/tracker-experience";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { currentOwnerHash } from "@/lib/server/http";
import { countActiveTracked } from "@/lib/server/product-store";
import { loadResearchContext } from "@/lib/server/workspace-research";

export default function Page({ params }: PageProps<"/analyse/[id]/tracker">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/tracker">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const owner = await currentOwnerHash();
  const [{ payload, tracked }, usedSlots] = await Promise.all([loadResearchContext(snapshot), owner ? countActiveTracked(owner) : Promise.resolve(0)]);
  const result = payload.research?.result ?? null;
  return (
    <>
      <WorkspaceHeader slug="tracker" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
      <TrackerExperience
        analysisId={snapshot.id}
        opportunities={result?.opportunities ?? []}
        paid={payload.entitlement.founderPass}
        initialEntries={tracked}
        researchDone={Boolean(result)}
        usedSlots={usedSlots}
      />
    </>
  );
}
