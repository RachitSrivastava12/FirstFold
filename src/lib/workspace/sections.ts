import type { AnalysisSnapshot } from "@/lib/analysis/types";

/**
 * The founder's workspace: five destinations, one per question FirstFold
 * helps answer. Upcoming sections are real routes with honest "not yet"
 * states; flipping `status` (and adding the page's content) is all a later
 * phase needs to do.
 */

export type SectionStatus = "available" | "upcoming";

export type WorkspaceSection = {
  slug: "overview" | "opportunities" | "intelligence" | "website" | "tracker" | "product" | "customers" | "market" | "growth";
  label: string;
  /** Used where space is tight (mobile tab bar). */
  shortLabel: string;
  question: string;
  status: SectionStatus;
};

export const WORKSPACE_SECTIONS: readonly WorkspaceSection[] = [
  { slug: "overview", label: "Overview", shortLabel: "Overview", question: "Your next step, at a glance.", status: "available" },
  { slug: "opportunities", label: "Opportunities", shortLabel: "Find", question: "Who could need your product, and where can you reach them?", status: "available" },
  { slug: "intelligence", label: "Market Intelligence", shortLabel: "Market", question: "What the evidence says about your market.", status: "available" },
  {
    slug: "website",
    label: "Website Review",
    shortLabel: "Website",
    question: "Is your website communicating the right message?",
    status: "available",
  },
  { slug: "tracker", label: "Tracker", shortLabel: "Saved", question: "Keep the promising opportunities moving.", status: "available" },
];

export const LEGACY_SECTIONS: readonly WorkspaceSection[] = [
  {
    slug: "product",
    label: "Product Intelligence",
    shortLabel: "Product",
    question: "What does your product enable, and what should you test?",
    status: "available",
  },
  {
    slug: "customers",
    label: "Customer Discovery",
    shortLabel: "Customers",
    question: "Which companies show a relevant workflow?",
    status: "available",
  },
  {
    slug: "market",
    label: "Market Opportunities",
    shortLabel: "Market",
    question: "Where are the best opportunities in your market?",
    status: "upcoming",
  },
  {
    slug: "growth",
    label: "Growth Plan",
    shortLabel: "Growth",
    question: "What should you do over the next 30 days to win customers?",
    status: "upcoming",
  },
];

export type SectionSlug = WorkspaceSection["slug"];

/** Where a finished analysis lands. */
export const DEFAULT_SECTION: SectionSlug = "overview";

export function getSection(slug: SectionSlug): WorkspaceSection {
  const section = [...WORKSPACE_SECTIONS, ...LEGACY_SECTIONS].find((item) => item.slug === slug);
  if (!section) throw new Error(`Unknown workspace section: ${slug}`);
  return section;
}

export function workspaceHref(analysisId: string, slug: SectionSlug = DEFAULT_SECTION): string {
  return `/analyse/${analysisId}/${slug}`;
}

/** The analysis progress screen, which drives the pipeline. */
export function progressHref(analysisId: string): string {
  return `/analyse/${analysisId}`;
}

/** Which section a pathname points at, if any. */
export function sectionFromPathname(pathname: string | null): SectionSlug | null {
  const last = pathname?.split("/").filter(Boolean).at(-1);
  return [...WORKSPACE_SECTIONS, ...LEGACY_SECTIONS].find((section) => section.slug === last)?.slug ?? null;
}

/**
 * The workspace shows results, it never runs the pipeline. It opens once the
 * analysis is complete, or has stopped after producing a product profile
 * (partial results stay useful). Anything still in flight belongs on the
 * progress screen, which is what advances it.
 */
export function workspaceGate(snapshot: Pick<AnalysisSnapshot, "status" | "profile">): "open" | "in_progress" {
  if (snapshot.status === "completed") return "open";
  if (snapshot.status === "failed" && snapshot.profile) return "open";
  return "in_progress";
}

/** The name to show for the analysed product: its verified name, else the domain. */
export function displayName(snapshot: Pick<AnalysisSnapshot, "profile" | "domain">): string {
  return snapshot.profile?.productName.value?.trim() || snapshot.domain;
}
