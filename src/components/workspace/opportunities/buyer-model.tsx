"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "any", label: "Let research decide", hint: "Inferred from your website" },
  { value: "businesses", label: "Businesses", hint: "Companies or teams pay" },
  { value: "developers", label: "Developers", hint: "Engineers adopt and pay" },
  { value: "prosumers", label: "Individual pros", hint: "Traders, creators, freelancers pay for themselves" },
  { value: "consumers", label: "Consumers", hint: "Everyday personal use" },
  { value: "marketplace", label: "Two-sided marketplace", hint: "Buyers and sellers" },
] as const;

/**
 * The founder's correction of who pays. Saved to the founder context (no
 * provider call); the next research run uses it to choose where to search.
 */
export function BuyerModelPicker({ analysisId, initial }: { analysisId: string; initial: string | null }) {
  const [value, setValue] = useState(initial ?? "any");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function choose(next: string) {
    const previous = value;
    setValue(next);
    setState("saving");
    try {
      const url = `/api/analyses/${analysisId}/context`;
      const current = await fetch(url, { cache: "no-store" }).then((response) => (response.ok ? response.json() : { context: null }));
      const { updatedAt: _updatedAt, ...context } = current.context ?? { competitors: [], excludedIndustries: [], notSupported: [], extraCapabilities: [] };
      void _updatedAt;
      const response = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...context, customerType: next }),
      });
      if (!response.ok) throw new Error();
      setState("saved");
    } catch {
      setValue(previous);
      setState("error");
    }
  }

  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-bold">Who pays for it?</legend>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex cursor-pointer flex-col rounded-xl border px-3.5 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-scribble",
              value === option.value ? "border-ink bg-sun-soft" : "border-sand-deep bg-white hover:border-ink/40",
            )}
          >
            <input type="radio" name="buyer-model" value={option.value} checked={value === option.value} onChange={() => void choose(option.value)} className="sr-only" />
            <span className="font-semibold">{option.label}</span>
            <span className="text-xs text-muted">{option.hint}</span>
          </label>
        ))}
      </div>
      <p className="mt-2 h-4 text-xs text-muted" aria-live="polite">
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved. Research will search where these buyers are." : state === "error" ? "Couldn’t save that. Try again." : ""}
      </p>
    </fieldset>
  );
}
