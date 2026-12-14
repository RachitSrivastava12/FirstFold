import type { Metadata } from "next";
import { Suspense } from "react";
import { OpportunityExperience } from "@/components/workspace/opportunities/opportunity-experience";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { requireWorkspace } from "@/lib/server/workspace";
import { loadResearchContext } from "@/lib/server/workspace-research";
import { SignInPrompt } from "@/components/auth/sign-in-prompt";

export const metadata: Metadata = { title: "Opportunities" };

export default function Page({ params, searchParams }: PageProps<"/analyse/[id]/opportunities">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} searchParams={searchParams} /></Suspense>;
}

async function Content({ params, searchParams }: PageProps<"/analyse/[id]/opportunities">) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const { payload, tracked, hints, signedIn } = await loadResearchContext(snapshot);
  if (!signedIn) {
    return (
      <>
        <WorkspaceHeader slug="opportunities" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
        <div className="workspace-container py-7 sm:py-9">
          <SignInPrompt next={`/analyse/${snapshot.id}/opportunities`} title="Sign in to find your customers" body="Customer research runs in your account, so results, saved prospects and research credits stay with you on any device. Your website review stays public." />
        </div>
      </>
    );
  }
  const cancelled = (await searchParams).checkout === "cancelled";
  return (
    <>
      <WorkspaceHeader slug="opportunities" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
      <OpportunityExperience
        analysisId={snapshot.id}
        initial={payload}
        hints={hints}
        savedIds={tracked.filter((entry) => entry.status !== "dismissed").map((entry) => entry.opportunityId)}
        checkoutCancelled={cancelled}
      />
    </>
  );
}
