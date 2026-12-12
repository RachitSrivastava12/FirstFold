import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AnalysisUnavailable } from "@/components/analysis/analysis-states";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { WorkspaceSkeleton } from "@/components/workspace/workspace-skeletons";
import { loadWorkspace } from "@/lib/server/workspace";
import { progressHref, workspaceGate } from "@/lib/workspace/sections";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * The workspace around a finished analysis. The shell reads the analysis once
 * (owner-checked); moving between pages keeps this layout mounted, so only
 * the page below re-renders. Nothing here runs the pipeline.
 */
export default function WorkspaceLayout({ children, params }: LayoutProps<"/analyse/[id]">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <WorkspaceFrame params={params}>{children}</WorkspaceFrame>
    </Suspense>
  );
}

async function WorkspaceFrame({ params, children }: { params: Promise<{ id: string }>; children: React.ReactNode }) {
  const { id } = await params;
  const load = await loadWorkspace(id);
  if (load.kind !== "ok") return <AnalysisUnavailable code={load.code} />;
  if (workspaceGate(load.snapshot) !== "open") redirect(progressHref(id));
  return <WorkspaceShell snapshot={load.snapshot}>{children}</WorkspaceShell>;
}
