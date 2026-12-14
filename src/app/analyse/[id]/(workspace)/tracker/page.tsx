import type { Metadata } from "next";
import { Suspense } from "react";
import { TrackerExperience } from "@/components/workspace/tracker/tracker-experience";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { requireAccountOwner } from "@/lib/server/http";
import { countActiveTracked } from "@/lib/server/product-store";
import { loadResearchContext } from "@/lib/server/workspace-research";
import { SignInPrompt } from "@/components/auth/sign-in-prompt";

export const metadata: Metadata = { title: "Tracker" };

export default function Page({ params }: PageProps<"/analyse/[id]/tracker">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/tracker">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const { payload, tracked, signedIn } = await loadResearchContext(snapshot);
  if (!signedIn) {
    return (
      <>
        <WorkspaceHeader slug="tracker" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
        <div className="workspace-container py-7 sm:py-9">
          <SignInPrompt next={`/analyse/${snapshot.id}/tracker`} title="Sign in to use your tracker" body="Saved prospects, notes and drafts are kept in your account." />
        </div>
      </>
    );
  }
  const usedSlots = await countActiveTracked(await requireAccountOwner());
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
