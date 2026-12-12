import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
export default function Page({ params }: PageProps<"/analyse/[id]/market">) { return <Suspense fallback={<WorkspacePageSkeleton />}><Redirect params={params}/></Suspense>; }
async function Redirect({ params }: { params: PageProps<"/analyse/[id]/market">["params"] }) { const { id } = await params; return redirect(`/analyse/${id}/intelligence`); }
