"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

const POLL_MS = 6_000;
const STALE_MS = 45_000;

type Snapshot = { research: { status: string; phase: string; working: boolean; updatedAt: string } | null } | null;

/**
 * Keeps workspace pages in step with research that runs on the server.
 * While a run is active it reads its status, refreshes the page when the
 * phase or status changes, and nudges a run no worker has touched for a
 * while. It never starts research. The Opportunities page polls by itself.
 */
export function ResearchPulse({ analysisId }: { analysisId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  const nudged = useRef(0);
  const onOpportunities = pathname?.endsWith("/opportunities") ?? false;

  useEffect(() => {
    if (onOpportunities) return;
    const url = `/api/analyses/${analysisId}/opportunities`;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      let active = false;
      try {
        const response = await fetch(url, { cache: "no-store" });
        const body: Snapshot = response.ok ? await response.json() : null;
        const research = body?.research ?? null;
        if (cancelled) return;
        const key = research ? `${research.status}:${research.phase}` : "none";
        if (last.current !== null && last.current !== key) router.refresh();
        last.current = key;
        active = Boolean(research && (research.status === "queued" || research.status === "running"));
        if (active && research && !research.working && Date.now() - Date.parse(research.updatedAt) > STALE_MS && Date.now() - nudged.current > STALE_MS) {
          nudged.current = Date.now();
          void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "advance" }) }).catch(() => {});
        }
      } catch {
        active = true;
      }
      if (!cancelled && active) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [analysisId, onOpportunities, router]);

  return null;
}
