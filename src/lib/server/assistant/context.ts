import type { AnalysisSnapshot } from "@/lib/analysis/types";
import { ASSISTANT_PAGE_LABELS, type AssistantPage } from "@/lib/assistant";
import type { FounderContext, Opportunity, OpportunityResearch } from "@/lib/intelligence/opportunities";
import type { OpportunityPayload } from "@/lib/server/opportunity-access";
import type { TrackedOpportunity } from "@/lib/server/product-store";

/**
 * Builds the workspace context Ask FirstFold answers from.
 *
 * Everything here comes from data the server already read for this owner
 * and, for research, from `opportunityPayload`: the same plan projection the
 * dashboard uses. Items an Explorer can't see never reach this function, so
 * no prompt can talk the model into revealing them. Hidden items are passed
 * only as counts.
 *
 * Sections are ordered by the current page and the question, and every
 * section and the whole context have hard character caps.
 */

export const CONTEXT_MAX_CHARS = 16_000;

type SectionId = "product" | "founder" | "research" | "opportunities" | "market" | "competitors" | "website" | "segments" | "tracker";

const SECTION_CAPS: Record<SectionId, number> = {
  product: 2_400,
  founder: 800,
  research: 700,
  opportunities: 5_500,
  market: 2_800,
  competitors: 2_200,
  website: 3_000,
  segments: 1_600,
  tracker: 1_800,
};

const PAGE_ORDER: Record<AssistantPage, SectionId[]> = {
  overview: ["product", "founder", "research", "opportunities", "market", "website", "segments", "tracker", "competitors"],
  opportunities: ["product", "founder", "research", "opportunities", "tracker", "segments", "market", "competitors", "website"],
  intelligence: ["product", "founder", "research", "market", "competitors", "segments", "opportunities", "website", "tracker"],
  website: ["product", "founder", "website", "segments", "research", "competitors", "market", "opportunities", "tracker"],
  tracker: ["product", "founder", "research", "tracker", "opportunities", "segments", "market", "competitors", "website"],
};

/** Questions about these topics pull the matching section forward. */
const TOPICS: Array<{ pattern: RegExp; section: SectionId }> = [
  { pattern: /pric|competit|alternativ|differentiat|position/i, section: "competitors" },
  { pattern: /headline|homepage|website|landing|copy|cta|value prop/i, section: "website" },
  { pattern: /pain|market|gap|experiment|evidence|trend/i, section: "market" },
  { pattern: /prospect|outreach|approach|lead|compan|customer|reach out|message|email/i, section: "opportunities" },
  { pattern: /follow.?up|saved|tracker|contacted|replied/i, section: "tracker" },
  { pattern: /segment|audience|icp|who (should|to) target/i, section: "segments" },
];

export type AssistantContextInput = {
  page: AssistantPage;
  question: string;
  snapshot: AnalysisSnapshot;
  /** Already projected for the owner's plan (opportunityPayload). */
  payload: OpportunityPayload;
  tracked: TrackedOpportunity[];
  founder: FounderContext | null;
};

const clip = (text: string | null | undefined, max: number): string => {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

function capSection(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 20)}\n[section truncated]` : text;
}

function product(snapshot: AnalysisSnapshot): string {
  const profile = snapshot.profile;
  const lines = [`## Product (from the founder's website, ${snapshot.normalizedUrl})`];
  if (!profile) return `${lines[0]}\nThe product profile is not available.`;
  const fact = (label: string, value: string | null | undefined, basis?: string) => {
    if (value) lines.push(`- ${label}: ${clip(value, 400)}${basis && basis !== "observed" ? ` (${basis})` : ""}`);
  };
  fact("Name", profile.productName.value);
  fact("Description", profile.description.value, profile.description.basis);
  fact("Category", profile.category.value, profile.category.basis);
  fact("Value proposition", profile.valueProposition.value, profile.valueProposition.basis);
  fact("Primary problem", profile.primaryProblem.value, profile.primaryProblem.basis);
  fact("Target audience", profile.targetAudience.value, profile.targetAudience.basis);
  fact("Business model", profile.businessModel.value, profile.businessModel.basis);
  fact("Pricing (own site)", profile.pricing.value, profile.pricing.basis);
  fact("Current positioning", profile.currentPositioning.value, profile.currentPositioning.basis);
  if (profile.capabilities.length) lines.push(`- Capabilities: ${profile.capabilities.slice(0, 8).map((item) => clip(item.value, 120)).join("; ")}`);
  if (profile.differentiators.length) lines.push(`- Differentiators: ${profile.differentiators.slice(0, 5).map((item) => clip(item.value, 140)).join("; ")}`);
  return lines.join("\n");
}

function founder(context: FounderContext | null): string {
  if (!context) return "";
  const lines = ["## Founder corrections and preferences (provided by the founder; take precedence over inferences)"];
  if (context.targetAudience) lines.push(`- Target audience: ${clip(context.targetAudience, 200)}`);
  if (context.customerType) lines.push(`- Customer type: ${context.customerType}`);
  if (context.geography) lines.push(`- Geography: ${clip(context.geography, 120)}`);
  if (context.competitors.length) lines.push(`- Competitors named by founder: ${context.competitors.map((item) => clip(item, 60)).join(", ")}`);
  if (context.excludedIndustries.length) lines.push(`- Excluded industries: ${context.excludedIndustries.map((item) => clip(item, 60)).join(", ")}`);
  if (context.notSupported.length) lines.push(`- Product does NOT do: ${context.notSupported.map((item) => clip(item, 80)).join("; ")}`);
  if (context.extraCapabilities.length) lines.push(`- Additional capabilities: ${context.extraCapabilities.map((item) => clip(item, 80)).join("; ")}`);
  if (context.notes) lines.push(`- Notes: ${clip(context.notes, 300)}`);
  return lines.length > 1 ? lines.join("\n") : "";
}

function researchStatus(payload: OpportunityPayload): string {
  const research = payload.research;
  const plan = payload.entitlement.founderPass ? "Founder Pass" : "Explorer (free)";
  const lines = ["## Research status", `- Plan: ${plan}`];
  if (!research) {
    lines.push("- Opportunity research has NOT been run for this workspace. There are no verified prospects, competitor profiles or market findings yet. Answer from the website analysis and say research would add evidence.");
    return lines.join("\n");
  }
  if (research.status === "queued" || research.status === "running") lines.push("- Research is still running. Findings below are verified so far; more may arrive.");
  else if (research.status === "failed") lines.push(`- The last research run failed${research.error ? ` (${clip(research.error.title, 120)})` : ""}. Only findings listed below exist.`);
  else if (research.result?.completeness === "partial") lines.push("- Research finished partially: only the findings below were verified.");
  else lines.push(`- Research completed${research.result ? ` on ${research.result.generatedAt.slice(0, 10)}` : ""}.`);
  const hidden = payload.restricted;
  const notes: string[] = [];
  if (hidden.opportunities) notes.push(`${hidden.opportunities} more opportunities`);
  if (hidden.painPoints) notes.push(`${hidden.painPoints} more pain points`);
  if (hidden.gaps) notes.push(`${hidden.gaps} market gaps`);
  if (hidden.experiments) notes.push(`${hidden.experiments} more experiments`);
  if (hidden.competitorDetails) notes.push("competitor capabilities and pricing");
  if (notes.length) lines.push(`- Locked on the Explorer plan (Founder Pass unlocks them): ${notes.join(", ")}. You have NO details about locked items; never guess or describe them.`);
  return lines.join("\n");
}

function opportunityLine(item: Opportunity, detailed: boolean): string {
  const parts = [`### ${clip(item.subject.name, 120)} — ${item.track} · ${item.label.replace(/_/g, " ")}`];
  if (item.subject.url) parts.push(`URL: ${item.subject.url}`);
  if (item.prospect?.basis) parts.push(`Basis: ${item.prospect.basis === "active_demand" ? "active demand (they stated a need)" : "inferred fit (no stated need)"}`);
  if (item.assessment) parts.push(`Fit: ${item.assessment.fit.level}; intent: ${item.assessment.intent.level.replace(/_/g, " ")}; confidence: ${item.assessment.confidence.level}`);
  parts.push(`Summary: ${clip(item.summary, detailed ? 400 : 220)}`);
  if (item.fitExplanation) parts.push(`Why it fits: ${clip(item.fitExplanation, detailed ? 400 : 200)}`);
  if (item.demand) parts.push(`Demand: ${item.demand.signal.replace(/_/g, " ")}, buying intent ${item.demand.buyingIntent.replace(/_/g, " ")}`);
  if (item.account) {
    if (item.account.workflow) parts.push(`Workflow: ${clip(item.account.workflow, 200)}`);
    if (item.account.decisionMakerRole) parts.push(`Likely decision-maker role (hypothesis): ${clip(item.account.decisionMakerRole, 100)}`);
    if (item.account.contactRoute) parts.push(`Published contact route: ${clip(item.account.contactRoute.value, 160)}`);
    if (detailed && item.account.outreachAngle) parts.push(`Outreach angle: ${clip(item.account.outreachAngle, 300)}`);
  }
  if (item.prospect?.people.length) parts.push(`Named people (from public pages): ${item.prospect.people.slice(0, 3).map((person) => `${clip(person.name, 60)}${person.role ? ` (${clip(person.role, 60)})` : ""}`).join(", ")}`);
  if (item.channel) parts.push(`Channel: ${item.channel.type.replace(/_/g, " ")}; promotion ${item.channel.promotionAllowed}`);
  parts.push(`Suggested action: ${clip(item.action.summary, 220)}${item.action.caution ? ` Caution: ${clip(item.action.caution, 160)}` : ""}`);
  const evidence = item.evidence.slice(0, detailed ? 3 : 2).map((source) => `  - ${source.url}${source.publishedAt ? ` (${source.publishedAt.slice(0, 10)})` : ""}: "${clip(source.excerpt, detailed ? 300 : 180)}"`);
  parts.push(`Verified evidence:\n${evidence.join("\n")}`);
  if (detailed && item.uncertainties.length) parts.push(`Uncertainties: ${item.uncertainties.map((text) => clip(text, 160)).join("; ")}`);
  if (detailed && item.messageDraft) parts.push(`Existing draft message: ${clip(item.messageDraft, 600)}`);
  return parts.join("\n");
}

function visibleOpportunities(payload: OpportunityPayload): Opportunity[] {
  return payload.research?.result?.opportunities ?? payload.research?.live?.findings ?? [];
}

/** Opportunities the question names come first, with full detail. */
function mentioned(items: Opportunity[], question: string): Set<string> {
  const text = question.toLowerCase();
  return new Set(items.filter((item) => item.subject.name.trim().length >= 3 && text.includes(item.subject.name.trim().toLowerCase())).map((item) => item.id));
}

function opportunities(payload: OpportunityPayload, question: string, page: AssistantPage): string {
  const items = visibleOpportunities(payload);
  if (!items.length) return payload.research ? "## Verified opportunities\nNo opportunities have been verified yet." : "";
  const named = mentioned(items, question);
  const ordered = [...items.filter((item) => named.has(item.id)), ...items.filter((item) => !named.has(item.id))].slice(0, 12);
  const detailedDefault = page === "opportunities" ? 3 : 1;
  const body = ordered.map((item, index) => opportunityLine(item, named.has(item.id) || (named.size === 0 && index < detailedDefault)));
  return `## Verified opportunities (${items.length} visible on this plan)\n${body.join("\n\n")}`;
}

function competitors(result: OpportunityResearch | null, live: OpportunityPayload["research"]): string {
  const list = result?.competitors ?? live?.live?.competitors ?? [];
  if (!list.length) return "";
  const lines = list.slice(0, 8).map((item) => {
    const bits = [`- ${clip(item.name, 80)}${item.url ? ` (${item.url})` : ""} [${item.basis === "founder" ? "named by founder" : "found publicly"}]`];
    if (item.positioning) bits.push(`  Positioning: ${clip(item.positioning, 200)}`);
    if (item.profile?.audience) bits.push(`  Stated audience: "${clip(item.profile.audience.text, 160)}" (${item.profile.audience.url})`);
    if (item.profile?.capabilities.length) bits.push(`  Capabilities: ${item.profile.capabilities.map((cap) => clip(cap.name, 50)).join(", ")}`);
    if (item.profile && item.profile.pricing.model !== "not_published") bits.push(`  Pricing (${item.profile.pricing.model}): ${clip(item.profile.pricing.summary, 160)}${item.profile.pricing.quote ? ` — "${clip(item.profile.pricing.quote.text, 120)}" (${item.profile.pricing.quote.url})` : ""}`);
    return bits.join("\n");
  });
  const substitutes = result?.substitutes.length ? `\nSubstitutes (hypotheses, not verified): ${result.substitutes.map((item) => clip(item, 60)).join(", ")}` : "";
  return `## Competitors\nPricing appears only where it was read from the competitor's own page; otherwise it is unknown.\n${lines.join("\n")}${substitutes}`;
}

function market(result: OpportunityResearch | null, live: OpportunityPayload["research"]): string {
  const synthesis = result?.market;
  const lines: string[] = [];
  if (synthesis) {
    if (synthesis.primaryMove) lines.push(`Recommended primary move: ${clip(synthesis.primaryMove.title, 90)} — ${clip(synthesis.primaryMove.why, 220)}`);
    for (const pain of synthesis.painPoints) {
      lines.push(`- Pain point (${pain.frequency}, ${pain.independentSources} source${pain.independentSources === 1 ? "" : "s"}): ${clip(pain.problem, 200)}\n  Evidence: ${pain.evidence.slice(0, 2).map((source) => source.url).join(", ")}`);
    }
    for (const gap of synthesis.gaps) lines.push(`- Market gap [${gap.basis}]: ${clip(gap.observation, 260)}`);
    for (const experiment of synthesis.experiments) lines.push(`- Experiment: ${clip(experiment.title, 100)} — ${clip(experiment.what, 200)} Metric: ${clip(experiment.metric, 120)}`);
    if (synthesis.limitations.length) lines.push(`Limitations: ${synthesis.limitations.slice(0, 3).map((text) => clip(text, 160)).join("; ")}`);
  } else if (live?.live?.pain.length) {
    lines.push("Verified first-hand problem reports so far (research still running):");
    for (const pain of live.live.pain.slice(0, 4)) lines.push(`- ${pain.url}: "${clip(pain.excerpt, 200)}"`);
  }
  return lines.length ? `## Market intelligence (from research)\n${lines.join("\n")}` : "";
}

function website(snapshot: AnalysisSnapshot): string {
  const review = snapshot.website;
  if (!review) return "";
  const lines = ["## Website review"];
  const hero = snapshot.homepage;
  if (hero?.title) lines.push(`- Page title: ${clip(hero.title, 160)}`);
  const first = review.firstImpression;
  if (first.headline) lines.push(`- Current headline: "${clip(first.headline.text, 200)}"`);
  if (first.subheadline) lines.push(`- Current subheadline: "${clip(first.subheadline.text, 240)}"`);
  if (first.primaryCta) lines.push(`- Current primary CTA: "${clip(first.primaryCta.text, 80)}"`);
  lines.push(`- First impression: ${clip(first.summary, 400)}`);
  for (const [label, rewrite] of [["Headline", review.messaging.headline], ["Subheadline", review.messaging.subheadline], ["CTA", review.messaging.primaryCta]] as const) {
    if (rewrite.verdict === "revise" && rewrite.proposed) lines.push(`- ${label} rewrite suggested: "${clip(rewrite.proposed, 200)}" — ${clip(rewrite.rationale, 200)}`);
    else if (rewrite.verdict === "keep") lines.push(`- ${label}: keep as is.`);
  }
  for (const fix of review.fixes) lines.push(`- Fix [${fix.priority}] ${clip(fix.title, 120)}: ${clip(fix.problem, 200)} Suggestion: ${clip(fix.suggestion, 240)}`);
  for (const check of review.health.filter((item) => item.status === "needs_attention")) lines.push(`- Health · ${check.dimension} (${check.status}): ${clip(check.finding, 180)}`);
  for (const strength of review.strengths) lines.push(`- Strength: ${clip(strength.title, 120)}`);
  return lines.join("\n");
}

function segments(snapshot: AnalysisSnapshot): string {
  const list = snapshot.customers?.segments ?? [];
  if (!list.length) return "";
  const lines = list.map((segment) => `- ${clip(segment.name, 100)} (confidence ${segment.confidence}, a hypothesis from the website): ${clip(segment.whyTheyFit, 240)}${segment.painPoints.length ? ` Pains: ${segment.painPoints.map((pain) => clip(pain, 100)).join("; ")}` : ""}`);
  return `## Customer segments (inferred from the website, not verified research)\n${lines.join("\n")}`;
}

function tracker(tracked: TrackedOpportunity[], payload: OpportunityPayload): string {
  if (!tracked.length) return "## Tracker\nNo prospects have been saved to the tracker yet.";
  // Same rule as the Tracker page: details come only from opportunities this plan can see.
  const byId = new Map(visibleOpportunities(payload).map((item) => [item.id, item]));
  const lines = tracked.slice(0, 15).map((entry) => {
    const item = byId.get(entry.opportunityId);
    const name = item ? clip(item.subject.name, 100) : "A saved opportunity (details not in the current results)";
    const days = Math.max(0, Math.round((Date.now() - Date.parse(entry.updatedAt)) / 86_400_000));
    return `- ${name}: status ${entry.status.replace(/_/g, " ")}, last updated ${Number.isFinite(days) ? `${days} day${days === 1 ? "" : "s"} ago` : "unknown"}${entry.notes ? `; founder notes: ${clip(entry.notes, 200)}` : ""}${entry.draft ? "; has a draft message" : ""}`;
  });
  return `## Tracker (saved prospects)\n${lines.join("\n")}`;
}

export function buildAssistantContext(input: AssistantContextInput): string {
  const { page, question, snapshot, payload, tracked } = input;
  const result = payload.research?.result ?? null;
  const builders: Record<SectionId, () => string> = {
    product: () => product(snapshot),
    founder: () => founder(input.founder),
    research: () => researchStatus(payload),
    opportunities: () => opportunities(payload, question, page),
    market: () => market(result, payload.research),
    competitors: () => competitors(result, payload.research),
    website: () => website(snapshot),
    segments: () => segments(snapshot),
    tracker: () => tracker(tracked, payload),
  };

  const order = [...PAGE_ORDER[page]];
  const boosted = TOPICS.filter((topic) => topic.pattern.test(question)).map((topic) => topic.section);
  for (const section of boosted.reverse()) {
    order.splice(order.indexOf(section), 1);
    order.splice(3, 0, section);
  }

  const header = `Workspace: ${snapshot.profile?.productName.value ?? snapshot.domain} (${snapshot.domain}). The founder is on the ${ASSISTANT_PAGE_LABELS[page]} page.`;
  let context = header;
  for (const id of order) {
    const text = builders[id]();
    if (!text) continue;
    const section = capSection(text, SECTION_CAPS[id]);
    if (context.length + section.length + 2 > CONTEXT_MAX_CHARS) {
      const room = CONTEXT_MAX_CHARS - context.length - 40;
      if (room > 400) context += `\n\n${section.slice(0, room)}\n[context truncated]`;
      break;
    }
    context += `\n\n${section}`;
  }
  return context;
}
