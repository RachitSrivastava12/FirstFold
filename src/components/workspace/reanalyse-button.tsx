"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { buttonStyles } from "@/components/ui/button-styles";
import { ApiError, submitAnalysis } from "@/lib/analysis";
import { parseWebsiteUrl } from "@/lib/validation";
import { progressHref } from "@/lib/workspace/sections";
import { cn } from "@/lib/utils";

/**
 * Starts a fresh analysis of the same website. Only ever runs on an explicit
 * click: it spends Firecrawl and model quota, and counts against rate limits.
 */
export function ReanalyseButton({ url, domain }: { url: string; domain: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ kind: "idle" | "starting" } | { kind: "error"; message: string }>({ kind: "idle" });

  async function start() {
    const parsed = parseWebsiteUrl(url);
    if (!parsed.success) {
      setState({ kind: "error", message: parsed.error });
      return;
    }
    setState({ kind: "starting" });
    try {
      const result = await submitAnalysis(parsed.data);
      router.push(progressHref(result.analysisId));
    } catch (error) {
      setState({ kind: "error", message: error instanceof ApiError ? error.message : "Something went wrong. Please try again." });
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={start}
        disabled={state.kind === "starting"}
        className={cn(buttonStyles.primary, "min-h-10 text-sm disabled:opacity-70")}
      >
        <RotateCcw aria-hidden="true" className={cn("size-4", state.kind === "starting" && "animate-spin motion-reduce:animate-none")} />
        {state.kind === "starting" ? "Starting…" : `Analyse ${domain} again`}
      </button>
      <p role="status" aria-live="polite" className="text-sm text-danger">
        {state.kind === "error" ? state.message : ""}
      </p>
    </div>
  );
}
