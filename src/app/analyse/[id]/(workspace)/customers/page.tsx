import { Suspense } from "react";
import { redirect } from "next/navigation";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";

/** Keep old bookmarks working without exposing the retired paid research route. */
export default function Page({ params }: PageProps<"/analyse/[id]/customers">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Redirect params={params}/></Suspense>;
}

async function Redirect({ params }: { params: PageProps<"/analyse/[id]/customers">["params"] }) {
  const { id } = await params;
  return redirect(`/analyse/${encodeURIComponent(id)}/opportunities`);
}
