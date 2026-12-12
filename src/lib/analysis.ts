import type { WebsiteUrl } from "@/lib/validation";
import type { AdvanceResponse, AnalysisSnapshot, ApiErrorBody, CreateAnalysisResponse } from "@/lib/analysis/types";

/**
 * Browser-side client for the analysis API. The single seam between the
 * landing page / analysis screen and the backend.
 */

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly title?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("network", "We couldn't reach FirstFold. Check your connection and try again.", 0);
  }

  const body = (await response.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!response.ok) {
    const error = (body as ApiErrorBody | null)?.error;
    throw new ApiError(
      error?.code ?? "internal",
      error?.message ?? "Something went wrong. Please try again.",
      response.status,
      error?.title,
      error?.retryAfterSeconds,
    );
  }
  if (body === null) throw new ApiError("internal", "Something went wrong. Please try again.", response.status);
  return body as T;
}

export type AnalysisSubmissionResult = { status: "started"; analysisId: string; reused: boolean };

export async function submitAnalysis(website: WebsiteUrl): Promise<AnalysisSubmissionResult> {
  const result = await request<CreateAnalysisResponse>("/api/analyses", {
    method: "POST",
    body: JSON.stringify({ url: website.url }),
  });
  return { status: "started", analysisId: result.analysisId, reused: result.reused };
}

export function fetchAnalysis(id: string, signal?: AbortSignal): Promise<AnalysisSnapshot> {
  return request<AnalysisSnapshot>(`/api/analyses/${encodeURIComponent(id)}`, { signal });
}

export function advanceAnalysis(id: string, options: { retry?: boolean; signal?: AbortSignal } = {}): Promise<AdvanceResponse> {
  return request<AdvanceResponse>(`/api/analyses/${encodeURIComponent(id)}/advance`, {
    method: "POST",
    body: JSON.stringify({ retry: options.retry ?? false }),
    signal: options.signal,
  });
}
