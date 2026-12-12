import type { WebsiteUrl } from "@/lib/validation";

/**
 * The single seam between the landing page and the analysis backend.
 *
 * Today nothing is sent anywhere: live analysis isn't built yet, so this
 * reports that honestly instead of pretending to start a job. When the backend
 * exists, replace the body with a request that creates an analysis and add a
 * `{ status: "started"; analysisId: string }` variant for the UI to route on.
 */
export type AnalysisSubmissionResult = {
  status: "unavailable";
  website: WebsiteUrl;
};

export async function submitAnalysis(website: WebsiteUrl): Promise<AnalysisSubmissionResult> {
  return { status: "unavailable", website };
}
