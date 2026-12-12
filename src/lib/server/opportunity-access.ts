import { toOpportunityView, type OpportunityView } from "@/lib/server/opportunities/pipeline";
import { RESEARCH_TRACKS, type Competitor, type Opportunity, type OpportunityResearch } from "@/lib/intelligence/opportunities";
import { entitlement } from "@/lib/server/product-store";
import type { AnalysisStore } from "@/lib/server/store/types";

/**
 * What each plan may see, applied on the server before anything is sent.
 *
 * Explorer: up to three qualified opportunities (best across tracks) with full
 * evidence and their drafts; every verified competitor with its positioning
 * and stated audience; one pain point and one experiment.
 * Founder Pass: everything the run verified.
 *
 * Hidden items are counted, never described, so nothing restricted leaks.
 */

export const FREE_OPPORTUNITY_LIMIT = 3;
export const FREE_PAIN_POINTS = 1;
export const FREE_EXPERIMENTS = 1;

export type Restricted = {
  opportunities: number;
  painPoints: number;
  gaps: number;
  experiments: number;
  /** Competitor capabilities and pricing are withheld (not "unpublished"). */
  competitorDetails: boolean;
};

export const NOTHING_RESTRICTED: Restricted = { opportunities: 0, painPoints: 0, gaps: 0, experiments: 0, competitorDetails: false };

/** The strongest item of each track first, then the next of each: a free preview spans what was found. */
export function freeSelection(opportunities: Opportunity[], limit = FREE_OPPORTUNITY_LIMIT): Opportunity[] {
  const queues = RESEARCH_TRACKS.map((track) => opportunities.filter((item) => item.track === track));
  const picked: Opportunity[] = [];
  for (let index = 0; picked.length < limit && queues.some((queue) => index < queue.length); index += 1) {
    for (const queue of queues) if (queue[index] && picked.length < limit) picked.push(queue[index]);
  }
  return picked;
}

function basicCompetitor(item: Competitor): Competitor {
  if (!item.profile) return item;
  return { ...item, profile: { ...item.profile, capabilities: [], pricing: { model: "not_published", summary: null, quote: null }, sharedCapabilities: [] } };
}

export function visibleOpportunityResult(result: OpportunityResearch, founderPass: boolean): OpportunityResearch {
  if (founderPass) return result;
  const picked = new Set(freeSelection(result.opportunities).map((item) => item.id));
  return {
    ...result,
    competitors: result.competitors.map(basicCompetitor),
    opportunities: result.opportunities.filter((item) => picked.has(item.id)),
    // Rejection samples could reveal hidden results' sources.
    rejected: [],
    market: result.market ? { ...result.market, painPoints: result.market.painPoints.slice(0, FREE_PAIN_POINTS), gaps: [], experiments: result.market.experiments.slice(0, FREE_EXPERIMENTS) } : result.market,
  };
}

export function restrictedCounts(result: OpportunityResearch | null, founderPass: boolean): Restricted {
  if (!result || founderPass) return NOTHING_RESTRICTED;
  const market = result.market;
  return {
    opportunities: Math.max(0, result.opportunities.length - Math.min(FREE_OPPORTUNITY_LIMIT, result.opportunities.length)),
    painPoints: Math.max(0, (market?.painPoints.length ?? 0) - FREE_PAIN_POINTS),
    gaps: market?.gaps.length ?? 0,
    experiments: Math.max(0, (market?.experiments.length ?? 0) - FREE_EXPERIMENTS),
    competitorDetails: result.competitors.some((item) => item.profile && (item.profile.capabilities.length > 0 || item.profile.pricing.model !== "not_published")),
  };
}

/** Shared owner-scoped result projection for pages and API responses. */
export function visibleOpportunityView(view: OpportunityView | null, founderPass: boolean): OpportunityView | null {
  if (!view || founderPass) return view;
  return {
    ...view,
    result: view.result ? visibleOpportunityResult(view.result, false) : null,
    live: view.live ? { ...view.live, competitors: view.live.competitors.map(basicCompetitor) } : null,
  };
}

export type OpportunityPayload = {
  research: OpportunityView | null;
  entitlement: { founderPass: boolean; credits: number; freeResearchUsed: boolean };
  restricted: Restricted;
  /** Kept for older clients: hidden opportunities. */
  hiddenCount: number;
};

/** Everything a workspace page needs about research, already projected for the owner's plan. */
export async function opportunityPayload(store: AnalysisStore, analysisId: string, owner: string): Promise<OpportunityPayload> {
  const [run, access] = await Promise.all([store.getResearch(analysisId, "opportunities"), entitlement(owner)]);
  if (!run) return { research: null, entitlement: access, restricted: NOTHING_RESTRICTED, hiddenCount: 0 };
  const view = toOpportunityView(run);
  const counted = restrictedCounts(view.result, access.founderPass);
  const liveDetails = !access.founderPass && (view.live?.competitors ?? []).some((item) => item.profile && (item.profile.capabilities.length > 0 || item.profile.pricing.model !== "not_published"));
  const restricted = { ...counted, competitorDetails: counted.competitorDetails || liveDetails };
  return { research: visibleOpportunityView(view, access.founderPass), entitlement: access, restricted, hiddenCount: restricted.opportunities };
}
