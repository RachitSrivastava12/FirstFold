import { after } from "next/server";
import { callbackOrigin, driveAndChain, verifyWorkerClaim } from "@/lib/server/opportunities/driver";
import { getStore } from "@/lib/server/store";

/**
 * Internal: continues a research run in a fresh request. Only accepts a
 * short-lived token signed by this server (see driver.ts); it carries the
 * analysis and its owner, so no browser session is involved. Responds at once
 * and works in after(). Never starts a run or charges a credit.
 */
export const maxDuration = 60;

export async function POST(request: Request) {
  const claim = verifyWorkerClaim(request.headers.get("x-firstfold-worker") ?? "");
  if (!claim) return new Response(null, { status: 404 });
  const store = getStore();
  // The owner must still own the analysis.
  if (!(await store.getForOwner(claim.analysisId, claim.owner))) return new Response(null, { status: 404 });
  const origin = callbackOrigin(request);
  after(() => driveAndChain({ store, analysisId: claim.analysisId, owner: claim.owner, origin, hop: claim.hop }));
  return new Response(null, { status: 202 });
}
