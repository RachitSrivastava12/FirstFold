import { opportunityResearchSchema, type Opportunity, type OpportunityResearch } from "@/lib/intelligence/opportunities";

const MAX_OPPORTUNITIES = 60;
const MAX_COMPETITORS = 10;
const MAX_LIMITATIONS = 12;

const subjectKey = (item: Opportunity) => (item.subject.url ? item.subject.url.toLowerCase().replace(/\/+$/, "") : `${item.track}:${item.subject.name.toLowerCase()}`);
const competitorKey = (item: { name: string; domain: string | null }) => (item.domain ?? item.name).toLowerCase().replace(/^www\./, "");

/** A previous run's result kept in the new run's state, if it still validates. */
export function previousResult(raw: unknown): OpportunityResearch | null {
  const parsed = opportunityResearchSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Carries a previous run's verified findings into a new result. New findings
 * win (they are fresher and re-ranked); a previous finding is kept when the
 * new run did not find the same source (ids are derived from the canonical
 * source URL, so tracker entries keep pointing at them) or the same subject.
 * Previous findings follow the new ones, so the new run's ranking leads.
 * Competitors are merged the same way. Nothing is re-verified or invented.
 */
export function mergeWithPrevious(next: OpportunityResearch, previous: OpportunityResearch | null): OpportunityResearch {
  if (!previous) return next;
  const ids = new Set(next.opportunities.map((item) => item.id));
  const subjects = new Set(next.opportunities.map(subjectKey));
  const carried = previous.opportunities.filter((item) => !ids.has(item.id) && !subjects.has(subjectKey(item)));
  const opportunities = [...next.opportunities, ...carried].slice(0, MAX_OPPORTUNITIES);
  const kept = opportunities.length - next.opportunities.length;

  const competitorKeys = new Set(next.competitors.map(competitorKey));
  const competitors = [...next.competitors, ...previous.competitors.filter((item) => !competitorKeys.has(competitorKey(item)))].slice(0, MAX_COMPETITORS);

  const limitations = kept > 0
    ? [...next.limitations.slice(0, MAX_LIMITATIONS - 1), `${kept} ${kept === 1 ? "finding comes" : "findings come"} from your previous research run (verified then, not re-checked in this run).`]
    : next.limitations;
  return { ...next, opportunities, competitors, limitations };
}
