import { RESEARCH_FOCUS_LABELS, type FounderContext } from "@/lib/intelligence/opportunities";
import type { CustomerInsights, ProductProfile } from "@/lib/intelligence/schema";
import { normalizeForMatch } from "@/lib/server/intelligence/evidence";
import { fenceUntrusted } from "@/lib/server/intelligence/prompts";

/**
 * The product as research sees it: the website profile, corrected by the
 * founder. Deterministic, no model call. Capabilities get short IDs (K1, K2…)
 * so the model can point at them and the server can show the profile's own
 * wording instead of the model's.
 */

export type BriefCapability = { id: string; text: string; source: "website" | "founder" };

export type ProductBrief = {
  name: string;
  domain: string;
  category: string | null;
  description: string | null;
  primaryProblem: string | null;
  problems: string[];
  audience: string | null;
  pricing: string | null;
  capabilities: BriefCapability[];
  useCases: string[];
  segments: string[];
  /** Things the product can't do: founder corrections first. */
  limitations: string[];
  /** Named by the founder; verified ones are added by the competitor stage. */
  founderCompetitors: string[];
  excludedIndustries: string[];
  geography: string | null;
  customerType: FounderContext["customerType"] | null;
  goal: FounderContext["acquisitionGoal"] | null;
  /** The founder's objective for this run ("Research deeper"), if any. */
  objective: string | null;
  focusAreas: string[];
  unknowns: string[];
  founderContextUsed: boolean;
  /** Developers are among the buyers or users (from the site's own words, or the founder). */
  developerFacing: boolean;
  /** The site offers a self-hosted, on-premises or open-source edition. */
  selfHostable: boolean;
};

const SELF_HOSTABLE = /\b(?:self[- ]host(?:ed|able|ing)?|on[- ]prem(?:ise|ises)?|open[- ]source|docker image|deploy (?:it )?on your own)\b/i;

const DEVELOPER_TERMS =
  /\b(?:api|sdk|developers?|cli|webhooks?|open[- ]source|library|npm|pypi|github|devops|infrastructure|endpoint|self-hosted|integration|engineers?|typescript|python)\b/i;

function removedByFounder(text: string, notSupported: string[]): boolean {
  const haystack = normalizeForMatch(text);
  return notSupported.some((item) => {
    const needle = normalizeForMatch(item);
    return needle.length >= 3 && haystack.includes(needle);
  });
}

export function buildProductBrief(
  input: { domain: string; profile: ProductProfile; customers: CustomerInsights | null; founder: FounderContext | null },
): ProductBrief {
  const { profile, customers, founder } = input;
  const notSupported = founder?.notSupported ?? [];
  const websiteCapabilities = profile.capabilities
    .map((item) => item.value.trim())
    .filter((text) => text && !removedByFounder(text, notSupported));
  const founderCapabilities = (founder?.extraCapabilities ?? []).map((text) => text.trim()).filter(Boolean);
  const capabilities: BriefCapability[] = [
    ...founderCapabilities.map((text) => ({ text, source: "founder" as const })),
    ...websiteCapabilities.map((text) => ({ text, source: "website" as const })),
  ]
    .filter((item, index, all) => all.findIndex((other) => normalizeForMatch(other.text) === normalizeForMatch(item.text)) === index)
    .slice(0, 14)
    .map((item, index) => ({ ...item, id: `K${index + 1}` }));

  const useCases = profile.useCases
    .map((item) => `${item.who}: ${item.workflow} (${item.outcome})`)
    .filter((text) => !removedByFounder(text, notSupported))
    .slice(0, 5);

  const text = [
    profile.category.value,
    profile.description.value,
    profile.targetAudience.value,
    founder?.targetAudience,
    ...capabilities.map((item) => item.text),
  ]
    .filter(Boolean)
    .join(" ");

  return {
    name: profile.productName.value?.trim() || input.domain,
    domain: input.domain,
    category: profile.category.value,
    description: profile.description.value,
    primaryProblem: profile.primaryProblem.value,
    problems: [profile.primaryProblem.value, ...profile.secondaryProblems.map((item) => item.value)].filter((item): item is string => Boolean(item)).slice(0, 5),
    audience: founder?.targetAudience?.trim() || profile.targetAudience.value,
    pricing: profile.pricing.value,
    capabilities,
    useCases,
    segments: (customers?.segments ?? []).map((segment) => segment.name),
    limitations: [...notSupported.map((item) => `Does not support: ${item}`), ...(founder?.notes ? [`Founder note: ${founder.notes}`] : [])].slice(0, 10),
    founderCompetitors: founder?.competitors ?? [],
    excludedIndustries: founder?.excludedIndustries ?? [],
    geography: founder?.geography?.trim() || null,
    customerType: founder?.customerType ?? null,
    goal: founder?.acquisitionGoal ?? null,
    objective: founder?.researchFocus?.objective?.trim() || null,
    focusAreas: (founder?.researchFocus?.areas ?? []).map((area) => RESEARCH_FOCUS_LABELS[area]),
    unknowns: [...profile.missingInformation, ...profile.uncertainties].slice(0, 6),
    founderContextUsed: Boolean(founder && (founder.targetAudience || founder.competitors.length || founder.notSupported.length || founder.extraCapabilities.length || founder.excludedIndustries.length || founder.acquisitionGoal || founder.customerType || founder.geography || founder.notes || founder.researchFocus?.objective || founder.researchFocus?.areas.length)),
    developerFacing: founder?.customerType === "developers" || DEVELOPER_TERMS.test(text),
    selfHostable: SELF_HOSTABLE.test([profile.description.value, profile.pricing.value, ...capabilities.map((item) => item.text)].filter(Boolean).join(" ")),
  };
}

/** The brief for a prompt. All of it derives from the founder's site or input, so it is fenced as untrusted. */
export function briefForPrompt(brief: ProductBrief): string {
  const lines = [
    `Product: ${brief.name} (${brief.domain})`,
    `Category: ${brief.category ?? "unknown"}`,
    `What it does: ${brief.description ?? "unknown"}`,
    `Problems it solves: ${brief.problems.join("; ") || "unknown"}`,
    `Intended users: ${brief.audience ?? "unknown"}`,
    `Pricing: ${brief.pricing ?? "unknown"}`,
    `Capabilities (cite by ID):\n${brief.capabilities.map((item) => `  ${item.id}: ${item.text}`).join("\n") || "  none listed"}`,
    `Use cases: ${brief.useCases.join("; ") || "none listed"}`,
    `Customer segments (hypotheses): ${brief.segments.join("; ") || "none"}`,
    `Limitations: ${brief.limitations.join("; ") || "none stated"}`,
    `Deployment: ${brief.selfHostable ? "a self-hosted or open-source edition is offered" : "managed service only (no self-hosted edition mentioned)"}`,
    brief.geography ? `Founder's target geography: ${brief.geography}` : "",
    brief.customerType ? `Founder sells to: ${brief.customerType}` : "",
    brief.excludedIndustries.length ? `Founder excludes industries: ${brief.excludedIndustries.join(", ")}` : "",
    brief.objective ? `Founder's research objective for this run: ${brief.objective}` : "",
    brief.focusAreas.length ? `Founder asked this run to focus on: ${brief.focusAreas.join(", ")}` : "",
  ].filter(Boolean);
  return fenceUntrusted(lines.join("\n"));
}
