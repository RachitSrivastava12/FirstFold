import { Suspense } from "react";
import type { Metadata } from "next";
import { WorkspacePageUnavailable } from "@/components/workspace/page-unavailable";
import { UpcomingSection } from "@/components/workspace/upcoming-section";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { requireWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Market Opportunities" };

/** Its own boundary, so moving between workspace pages shows the skeleton at once. */
export default function Page({ params }: PageProps<"/analyse/[id]/market">) {
  return (
    <Suspense fallback={<WorkspacePageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/market">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return <WorkspacePageUnavailable />;
  return (
    <>
      <WorkspaceHeader slug="market" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain} />
      <UpcomingSection slug="market" snapshot={snapshot} />
    </>
  );
}
