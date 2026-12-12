import { Suspense } from "react";
import type { Metadata } from "next";
import { CustomerDiscovery } from "@/components/workspace/customers/customer-discovery";
import { SourcesDrawer } from "@/components/workspace/sources-drawer";
import { WorkspacePageUnavailable } from "@/components/workspace/page-unavailable";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { requireWorkspace } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Customer Discovery" };

/** Its own boundary, so moving between workspace pages shows the skeleton at once. */
export default function Page({ params }: PageProps<"/analyse/[id]/customers">) {
  return (
    <Suspense fallback={<WorkspacePageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/customers">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return <WorkspacePageUnavailable />;
  return (
    <>
      <WorkspaceHeader
        slug="customers"
        websiteUrl={snapshot.normalizedUrl}
        domain={snapshot.domain}
        meta={<SourcesDrawer sources={snapshot.sources} coverage={snapshot.coverage} extractedAt={snapshot.homepage?.extractedAt ?? null} />}
      />
      <CustomerDiscovery snapshot={snapshot} />
    </>
  );
}
