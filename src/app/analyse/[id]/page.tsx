import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AnalysisExperience } from "@/components/analysis/analysis-experience";
import { AnalysisLoading, AnalysisUnavailable } from "@/components/analysis/analysis-states";
import { loadWorkspace } from "@/lib/server/workspace";
import { workspaceHref } from "@/lib/workspace/sections";

export const metadata: Metadata = {
  title: "Your analysis",
  robots: { index: false, follow: false },
};

/**
 * The progress screen. It drives the pipeline while an analysis runs; once
 * it's complete, the results live in the workspace, so this URL forwards
 * there (old links and refreshes keep working).
 */
export default function AnalysePage({ params }: PageProps<"/analyse/[id]">) {
  return (
    <Suspense fallback={<AnalysisLoading />}>
      <AnalysisLoader params={params} />
    </Suspense>
  );
}

async function AnalysisLoader({ params }: { params: PageProps<"/analyse/[id]">["params"] }) {
  const { id } = await params;
  const load = await loadWorkspace(id);
  if (load.kind !== "ok") return <AnalysisUnavailable code={load.code} />;
  if (load.snapshot.status === "completed") redirect(workspaceHref(id));
  return <AnalysisExperience initial={load.snapshot} />;
}
