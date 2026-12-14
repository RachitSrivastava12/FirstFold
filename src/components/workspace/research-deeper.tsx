"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Search } from "lucide-react";
import { Drawer } from "@/components/workspace/drawer";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { RESEARCH_FOCUS_AREAS, RESEARCH_FOCUS_LABELS, type ResearchFocusArea } from "@/lib/intelligence/opportunities";
import type { OpportunityPayload } from "@/lib/server/opportunity-access";
import type { ResearchDeeperState } from "@/lib/workspace/research-deeper-state";
import { researchAllowance } from "@/lib/workspace/allowance";
import { credits, formatAvailableAt } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";

export type ResearchDeeperPage = "overview" | "opportunities" | "intelligence";

const SUGGESTIONS: Record<ResearchDeeperPage, Array<{ text: string; areas: ResearchFocusArea[] }>> = {
  overview: [
    { text: "Run a full pass across customers, competitors and market pain.", areas: [] },
    { text: "Go deeper on my strongest customer segment.", areas: ["segments"] },
    { text: "Look for customers in a new country or region: ", areas: ["geography"] },
  ],
  opportunities: [
    { text: "Find more prospects in one industry: ", areas: ["industries"] },
    { text: "Focus on customers in a specific country or region: ", areas: ["geography"] },
    { text: "Find people publicly asking for a tool like mine.", areas: ["pain", "segments"] },
  ],
  intelligence: [
    { text: "Find competitors I haven’t listed yet.", areas: ["competitors"] },
    { text: "Compare competitor pricing and plans.", areas: ["pricing", "competitors"] },
    { text: "Investigate the most common complaints in my market.", areas: ["pain"] },
  ],
};

const noSubscription = () => () => {};

/**
 * "Research deeper": runs the existing research pipeline again for this
 * workspace, optionally steered by the founder's objective and focus areas
 * (saved with the founder context and read by strategy and query planning).
 * The server decides and charges (claim_workspace_research); this only
 * mirrors its rules so the cost is stated and confirmed before anything starts.
 */
export function ResearchDeeper({
  analysisId,
  state,
  page,
  productName,
  onStarted,
  variant = "primary",
}: {
  analysisId: string;
  state: ResearchDeeperState;
  page: ResearchDeeperPage;
  productName: string;
  /** On the Opportunities page the new run is shown in place; elsewhere the founder is taken there. */
  onStarted?: (next: OpportunityPayload) => void;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"compose" | "confirm">("compose");
  const [objective, setObjective] = useState("");
  const [areas, setAreas] = useState<ResearchFocusArea[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { entitlement: access, status } = state;
  const allowance = researchAllowance(access, state.workspace);
  const running = status === "queued" || status === "running";
  const completed = status === "completed";
  // Without a finished run, the workspace's included run is used first (no credit).
  const usesIncluded = !completed && allowance.includedAvailable;
  const when = useSyncExternalStore(noSubscription, () => (allowance.refreshAt ? formatAvailableAt(allowance.refreshAt) : null), () => null);

  const blocked: string | null = running
    ? "Research is already running for this workspace. New findings appear as they’re verified."
    : allowance.locked
      ? "This workspace is locked, so new research can’t run here. Results stay readable."
      : usesIncluded
        ? null
        : !access.founderPass
          ? "Explorer includes one research run. Founder Pass adds ten research credits: one credit runs new research for a workspace."
          : access.refreshesRemaining <= 0
            ? "You’ve used all your research credits. Existing results stay available."
            : allowance.refreshAt
              ? `This workspace was researched in the last 24 hours. New research is available ${when ?? "within 24 hours"}.`
              : null;

  const label = page === "overview" ? "Run full research" : "Research deeper";
  const balance = access.founderPass ? credits(access.refreshesRemaining) : usesIncluded ? "1 included run" : "Founder Pass";

  const close = () => {
    if (busy) return;
    setOpen(false);
    setStep("compose");
    setError("");
  };

  const toggle = (area: ResearchFocusArea) => setAreas((current) => (current.includes(area) ? current.filter((item) => item !== area) : [...current, area]));

  async function start() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/analyses/${analysisId}/opportunities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: completed ? "refresh" : "start", focus: { objective: objective.trim() || undefined, areas } }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message ?? "Research could not start. Nothing was charged.");
      setOpen(false);
      setStep("compose");
      if (onStarted) onStarted(body as OpportunityPayload);
      else router.push(`/analyse/${analysisId}/opportunities`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Research could not start. Nothing was charged.");
      setStep("compose");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-bold transition-transform active:scale-[0.98]",
          variant === "primary" ? "border-2 border-ink bg-sun text-ink shadow-tile hover:-translate-y-0.5" : "border-2 border-ink bg-white text-ink hover:bg-sand",
        )}
      >
        <Search aria-hidden="true" className="size-4" />
        {label}
        <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-semibold tabular-nums">{balance}</span>
      </button>

      <Drawer open={open} onClose={close} title={label} description={<><span className="font-semibold text-ink">{productName}</span> · {access.founderPass ? `${credits(access.refreshesRemaining)} available` : usesIncluded ? "Included research run available" : "Explorer"}</>}>
        {step === "compose" ? (
          <div className="space-y-6">
            <p className="text-sm leading-relaxed text-muted">
              Runs FirstFold’s research again with your product and workspace context. Tell it what to concentrate on, or leave this blank for a full pass. New findings are verified against public sources, as before.
            </p>

            <div>
              <label htmlFor="research-objective" className="text-sm font-semibold">What should this run investigate? <span className="font-normal text-muted">(optional)</span></label>
              <textarea
                id="research-objective"
                value={objective}
                onChange={(event) => setObjective(event.target.value.slice(0, 400))}
                rows={3}
                maxLength={400}
                placeholder="e.g. Digital agencies in the UK that manage many client websites"
                className="mt-2 w-full resize-none rounded-2xl border border-sand-deep bg-white px-4 py-3 text-[0.9375rem] outline-none placeholder:text-faint focus:border-ink/50"
              />
              <p className="mt-1 text-right text-xs text-faint tabular-nums">{objective.length}/400</p>
            </div>

            <div>
              <p className="font-mono text-[0.6875rem] tracking-wider text-faint uppercase">Suggestions</p>
              <ul className="mt-2 space-y-2">
                {SUGGESTIONS[page].map((suggestion) => (
                  <li key={suggestion.text}>
                    <button
                      type="button"
                      onClick={() => {
                        setObjective(suggestion.text);
                        setAreas((current) => [...new Set([...current, ...suggestion.areas])]);
                      }}
                      className="w-full rounded-2xl border border-sand-deep bg-white px-4 py-2.5 text-left text-sm transition-colors hover:border-ink/40 hover:bg-sun-soft/40"
                    >
                      {suggestion.text.replace(/: $/, "…")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <fieldset>
              <legend className="font-mono text-[0.6875rem] tracking-wider text-faint uppercase">Focus on</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {RESEARCH_FOCUS_AREAS.map((area) => {
                  const on = areas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(area)}
                      className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors", on ? "border-ink bg-ink text-cream" : "border-sand-deep bg-white hover:border-ink/40")}
                    >
                      {on && <Check aria-hidden="true" className="size-3.5" />}
                      {RESEARCH_FOCUS_LABELS[area]}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}

            <div className="space-y-3 border-t border-sand-deep pt-5">
              {blocked ? (
                <>
                  <p className="rounded-xl border border-sand-deep bg-sand/40 p-3 text-sm text-muted">{blocked}</p>
                  {!access.founderPass && !allowance.locked && !running && <UpgradeButton analysisId={analysisId} label="Get Founder Pass · $19" />}
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">
                    {usesIncluded ? "Uses this workspace’s included research run. No credit is used." : `Uses 1 research credit. You have ${credits(access.refreshesRemaining)}.`}{" "}
                    Saved prospects and their statuses stay in your tracker.
                  </p>
                  <button type="button" onClick={() => setStep("confirm")} className="min-h-11 rounded-full bg-ink px-6 text-sm font-bold text-cream hover:bg-ink/85">
                    Review and start
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="border-l-4 border-sun bg-white p-5 shadow-tile">
              <p className="font-hand text-xl text-scribble">Confirm</p>
              <p className="mt-1 font-display text-2xl leading-tight font-bold tracking-tight">
                {usesIncluded ? "Start your included research run?" : "Use 1 research credit?"}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {usesIncluded
                  ? "This uses the research run included with this workspace."
                  : `You’ll have ${credits(Math.max(0, access.refreshesRemaining - 1))} left. This workspace can run new research again after 24 hours.`}{" "}
                A run that fails before finding anything is returned automatically. Research takes a few minutes and keeps running if you close the tab.
              </p>
              <dl className="mt-4 space-y-1.5 text-sm">
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Objective</dt><dd className="min-w-0 break-words">{objective.trim() || "Full research pass"}</dd></div>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Focus</dt><dd>{areas.length ? areas.map((area) => RESEARCH_FOCUS_LABELS[area]).join(", ") : "Everything"}</dd></div>
              </dl>
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={busy} onClick={() => void start()} className="min-h-11 rounded-full bg-ink px-6 text-sm font-bold text-cream hover:bg-ink/85 disabled:opacity-50">
                {busy ? "Starting research…" : usesIncluded ? "Start included research" : "Use 1 credit and start"}
              </button>
              <button type="button" disabled={busy} onClick={() => setStep("compose")} className="min-h-11 text-sm font-semibold underline underline-offset-4 disabled:opacity-50">
                Back
              </button>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}
