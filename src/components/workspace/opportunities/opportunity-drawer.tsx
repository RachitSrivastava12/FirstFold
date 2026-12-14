"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bookmark, BookmarkCheck } from "lucide-react";
import { CopyButton } from "@/components/workspace/copy-button";
import { lowerFirst } from "@/lib/utils";
import { Drawer } from "@/components/workspace/drawer";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { CONFIDENCE_TEXT, FIT_TEXT, INTENT_TEXT, LABEL_TEXT, type Opportunity } from "@/lib/intelligence/opportunities";
import { CATEGORY_LABELS, categoryOf } from "@/lib/workspace/opportunity-categories";
import { BasisBadge, ProspectDetails } from "@/components/workspace/opportunities/prospect-identity";

/**
 * One opportunity, in the order a founder decides: who, what the source
 * says, why the product could help, what's uncertain, what to do, and how
 * to reach them. Saving writes to the tracker; nothing is ever sent.
 */
type DrawerProps = {
  analysisId: string;
  item: Opportunity | null;
  productName: string;
  saved: boolean;
  founderPass: boolean;
  /** Shown while research still runs: evidence only, saving waits for the final result. */
  live?: boolean;
  onClose: () => void;
  onSaved: (id: string, status: "saved" | "dismissed") => void;
};

export function OpportunityDrawer(props: DrawerProps) {
  const { item, onClose } = props;
  return (
    <Drawer open={!!item} onClose={onClose} title={item?.subject.name ?? "Opportunity"} description={item ? `${CATEGORY_LABELS[categoryOf(item)]} · ${LABEL_TEXT[item.label]}` : undefined}>
      {item && <DrawerBody key={item.id} {...props} item={item} />}
    </Drawer>
  );
}

function DrawerBody({ analysisId, item, productName, saved, founderPass, live = false, onSaved }: DrawerProps & { item: Opportunity }) {
  const [draft, setDraft] = useState(item.messageDraft ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "dismissed" | "limit" | "error">("idle");
  const [message, setMessage] = useState("");

  async function save(status: "saved" | "dismissed") {
    if (!item) return;
    // Explorer: dismissing something never saved needs no tracker row (and no slot).
    if (status === "dismissed" && !saved && !founderPass) {
      setState("dismissed");
      return;
    }
    setState("saving");
    const response = await fetch(`/api/analyses/${analysisId}/tracker`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId: item.id, status, notes: "", draft }),
    }).catch(() => null);
    if (response?.ok) {
      setState(status);
      onSaved(item.id, status);
      return;
    }
    const body = await response?.json().catch(() => null);
    setMessage(body?.error?.message ?? "Couldn’t save this opportunity.");
    setState(body?.error?.code === "upgrade_required" ? "limit" : "error");
  }

  const route = item.account?.contactRoute ?? null;
  const channel = item.channel ?? null;

  return (
        <div className="space-y-6 text-sm leading-relaxed">
          <section>
            <div className="mb-2 text-xs"><BasisBadge item={item} /></div>
            <p className="text-base">{item.summary}</p>
            {!item.prospect && item.subject.url && (
              <a href={item.subject.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline decoration-sun decoration-2 underline-offset-4">
                {hostOf(item.subject.url)} <ArrowUpRight aria-hidden="true" className="size-3" />
              </a>
            )}
          </section>

          <ProspectDetails item={item} />

          <section>
            <h3 className="font-mono text-xs tracking-wider text-scribble uppercase">What the source says</h3>
            {item.evidence.map((evidence) => (
              <blockquote key={`${evidence.url}:${evidence.excerpt}`} className="mt-2 border-l-4 border-sun bg-cream/70 p-4">
                <p>“{evidence.excerpt}”</p>
                <a className="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted underline-offset-4 hover:underline" href={evidence.url} target="_blank" rel="noopener noreferrer">
                  {evidence.author ? `${evidence.author} · ` : ""}{hostOf(evidence.url)} · {evidence.publishedAt ? new Date(evidence.publishedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "publication date unknown"} · checked verbatim
                  <ArrowUpRight aria-hidden="true" className="size-3" />
                </a>
              </blockquote>
            ))}
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <Fact title="Product fit">{item.assessment ? FIT_TEXT[item.assessment.fit.level] : item.compatibility === "direct" ? "Direct" : "Partial"}{item.matchedCapabilities.length ? `: ${item.matchedCapabilities.join("; ")}` : ""}</Fact>
            <Fact title="Buying intent">
              {item.assessment ? `${INTENT_TEXT[item.assessment.intent.level]}. ${item.assessment.intent.explanation}` : item.track === "demand" ? (item.demand?.buyingIntent === "stated" ? "Stated in the source" : "Not stated. A problem is not a purchase decision.") : item.track === "customers" ? "Not shown. They fit your buyer; they haven’t asked for this." : "Not applicable: a channel, not a buyer."}
            </Fact>
            <Fact title="Evidence confidence">{item.assessment ? `${CONFIDENCE_TEXT[item.assessment.confidence.level]}. ${item.assessment.confidence.reasons.map((reason, index) => (index === 0 ? reason : lowerFirst(reason))).join("; ")}` : "Not assessed in this saved result. Check the cited source."}</Fact>
          </section>

          <section>
            <h3 className="font-mono text-xs tracking-wider text-scribble uppercase">Why {productName} could help</h3>
            <p className="mt-2">{item.fitExplanation}</p>
            {item.account?.workflow && <p className="mt-2 text-muted">Workflow on their pages: {item.account.workflow}</p>}
          </section>

          <section>
            <h3 className="font-mono text-xs tracking-wider text-scribble uppercase">Still uncertain</h3>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-muted">
              {[...item.uncertainties, ...item.limitations].slice(0, 5).map((text) => <li key={text}>{text}</li>)}
            </ul>
          </section>

          <section className="rounded-xl bg-sun-soft/60 p-4">
            <h3 className="font-bold">Next step</h3>
            <p className="mt-1">{item.action.summary}</p>
            {item.action.caution && <p className="mt-2 text-xs text-muted">Be careful: {item.action.caution}</p>}
            {route && (
              <p className="mt-3 text-xs">
                <strong>Published by them:</strong>{" "}
                {route.kind === "contact_page" ? <a href={route.value} target="_blank" rel="noopener noreferrer" className="underline">{route.value}</a> : route.value}
                <span className="block text-muted">Check that this route welcomes this kind of message before using it.</span>
              </p>
            )}
            {channel && (
              <p className="mt-3 text-xs">
                <strong>Way in:</strong> {channel.submission === "verified" ? "the page shows how to submit or take part" : "no submission route found on the page"}
                {channel.rules && <span className="mt-1 block text-muted">Their rules: “{channel.rules}”</span>}
              </p>
            )}
          </section>

          {item.messageDraft ? (
            <section>
              <label htmlFor="outreach-draft" className="font-mono text-xs tracking-wider text-scribble uppercase">Editable first message</label>
              <textarea id="outreach-draft" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1200} rows={7} className="mt-2 w-full rounded-xl border border-sand-deep bg-white p-3" />
              <div className="mt-2 flex items-center justify-between text-xs text-muted">
                <span>Never sent by FirstFold. Edit it in your voice before using it.</span>
                <CopyButton text={draft} description="outreach draft" />
              </div>
            </section>
          ) : (
            <p className="text-xs text-muted">No message is suggested here: {item.action.kind === "join_community" || item.action.kind === "reply_in_thread" ? "take part as yourself first and disclose that you built the product." : "the next step isn’t a message."}</p>
          )}

          {live ? (
            <p className="sticky -bottom-5 -mx-5 -mb-5 border-t border-sand-deep bg-cream px-5 py-4 text-xs text-muted sm:-mx-6 sm:px-6">Verified while research runs. You can save it to your tracker when the run finishes.</p>
          ) : (
          <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-wrap items-center gap-2 border-t border-sand-deep bg-cream px-5 py-4 sm:-mx-6 sm:px-6">
            <button type="button" disabled={state === "saving"} onClick={() => void save("saved")} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2.5 font-bold text-cream disabled:opacity-50">
              {saved || state === "saved" ? <BookmarkCheck aria-hidden="true" className="size-4" /> : <Bookmark aria-hidden="true" className="size-4" />}
              {state === "saving" ? "Saving…" : saved || state === "saved" ? (item.messageDraft ? "Saved · update draft" : "Saved") : "Save to tracker"}
            </button>
            <button type="button" disabled={state === "saving"} onClick={() => void save("dismissed")} className="rounded-full border border-sand-deep bg-white px-4 py-2.5 font-semibold">Not relevant</button>
            <p className="w-full text-xs" aria-live="polite">
              {state === "saved" && <span className="text-leaf">Saved. <Link href={`/analyse/${analysisId}/tracker`} className="font-semibold underline">Open tracker →</Link></span>}
              {state === "dismissed" && <span className="text-muted">Marked not relevant. It won’t appear in your tracker.</span>}
              {state === "error" && <span className="text-coral">{message}</span>}
            </p>
            {state === "limit" && !founderPass && (
              <div className="w-full rounded-xl border border-sun bg-sun-soft/60 p-3 text-xs">
                <p className="mb-2">{message}</p>
                <UpgradeButton analysisId={analysisId} label="Track without limits · $19" />
              </div>
            )}
          </div>
          )}
        </div>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-sand-deep bg-white p-3">
      <p className="text-xs font-bold">{title}</p>
      <p className="mt-1 text-muted">{children}</p>
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
