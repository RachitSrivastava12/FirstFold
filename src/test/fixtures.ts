/**
 * Test fixtures for a fictional product, "Tidyshift". Used only by tests and
 * never imported by application code.
 */
import type { AnalysisSnapshot, SourceView } from "@/lib/analysis/types";
import { prospectSchema } from "@/lib/intelligence/prospects";
import type { CustomerInsights, ProductProfile, WebsiteAssessment } from "@/lib/intelligence/schema";

const unknown = { value: null, basis: "unknown" as const, evidence: null, sources: [], verified: false };

export const fixtureSources: SourceView[] = [
  { key: "S1", url: "https://tidyshift.example/", title: "Tidyshift — Shift scheduling for cafés", pageType: "homepage", truncated: false },
  { key: "S2", url: "https://tidyshift.example/pricing", title: "Pricing", pageType: "pricing", truncated: true },
];

export const fixtureProfile: ProductProfile = {
  websiteUrl: "https://tidyshift.example/",
  productName: { value: "Tidyshift", basis: "observed", evidence: "Tidyshift — Shift scheduling for cafés", sources: ["S1"], verified: true },
  description: { value: "Shift scheduling for cafés and restaurants.", basis: "observed", evidence: "Drag shifts into place", sources: ["S1"], verified: true },
  category: { value: "Workforce scheduling", basis: "inferred", evidence: null, sources: [], verified: false },
  valueProposition: { value: "Rotas done before the lunch rush.", basis: "observed", evidence: "Next week's rota, done before the lunch rush", sources: ["S1"], verified: true },
  primaryProblem: { value: "Building rotas takes owners hours.", basis: "inferred", evidence: null, sources: ["S1"], verified: false },
  secondaryProblems: [],
  capabilities: [{ value: "Shift swaps from staff phones", basis: "observed", evidence: "let staff swap shifts from their phones", sources: ["S1"], verified: true }],
  targetAudience: { value: "Café and restaurant owners", basis: "inferred", evidence: null, sources: ["S1"], verified: false },
  businessModel: unknown,
  pricing: { value: "$29 per location per month", basis: "observed", evidence: "$29 per location per month", sources: ["S2"], verified: true },
  currentPositioning: unknown,
  differentiators: [],
  companyClaims: [],
  useCases: [{ workflow: "Build weekly rotas and let staff swap shifts", who: "Café owner", capabilities: ["Shift swaps"], outcome: "Less manual coordination", basis: "inferred", evidence: null, sources: ["S1"], verified: false }],
  adoptionDrivers: [],
  monetisationFeatures: [],
  underservedUseCases: [],
  positioningExperiments: [],
  pricingPlans: [],
  callsToAction: [{ label: "Start free trial", purpose: "Sign up", evidence: null, sources: ["S1"], verified: true }],
  messagingWeaknesses: [],
  missingInformation: ["Whether it handles payroll"],
  positioningRecommendation: {
    recommendation: "Lead with the Square POS integration.",
    rationale: "It's the clearest reason to choose Tidyshift over a spreadsheet.",
    howToValidate: "Ask five Square-using owners.",
    sources: ["S1"],
  },
  uncertainties: ["Whether multi-location groups are a focus"],
};

export const fixtureWebsite: WebsiteAssessment = {
  firstImpression: {
    headline: { text: "Next week's rota, done before the lunch rush", sources: ["S1"] },
    subheadline: { text: "Drag shifts into place and let staff swap shifts from their phones.", sources: ["S1"] },
    primaryCta: { text: "Start free trial", sources: ["S1"] },
    summary: "Visitors see a scheduling tool for hospitality, but not who it's for until they scroll.",
  },
  health: [
    { dimension: "messaging_clarity", status: "clear", finding: "The headline says what it does.", evidence: "Next week's rota, done before the lunch rush", sources: ["S1"], verified: true },
    { dimension: "audience_clarity", status: "needs_attention", finding: "Cafés are only named in the page title.", evidence: null, sources: ["S1"], verified: false },
    { dimension: "value_proposition", status: "clear", finding: "Saving time on rotas comes across.", evidence: null, sources: [], verified: false },
    { dimension: "cta_clarity", status: "clear", finding: "One clear trial button.", evidence: "Start free trial", sources: ["S1"], verified: true },
    { dimension: "trust_credibility", status: "insufficient_evidence", finding: "", evidence: null, sources: [], verified: false },
    { dimension: "pricing_clarity", status: "clear", finding: "One price per location.", evidence: "$29 per location per month", sources: ["S2"], verified: true },
  ],
  strengths: [
    { title: "A concrete, time-bound promise", dimension: "messaging_clarity", whyItMatters: "Owners picture the outcome.", evidence: "Next week's rota, done before the lunch rush", sources: ["S1"], verified: true },
  ],
  fixes: [
    {
      title: "Name cafés in the headline",
      priority: "high",
      dimension: "audience_clarity",
      location: "Homepage hero",
      problem: "The hero never says who it's for.",
      whyItMatters: "Owners can't tell at a glance that it's built for them.",
      suggestion: "Add 'for cafés and restaurants' to the headline.",
      howToValidate: "Show the hero to five owners for five seconds and ask who it's for.",
      evidence: "Next week's rota, done before the lunch rush",
      sources: ["S1"],
      verified: true,
    },
    {
      title: "Show the Square integration above the fold",
      priority: "medium",
      dimension: "trust_credibility",
      location: "Homepage hero",
      problem: "Square is mentioned once, far down the page.",
      whyItMatters: "It's a deciding factor for Square users.",
      suggestion: "Add a 'Works with Square' line under the button.",
      howToValidate: "Ask recent sign-ups what made them try it.",
      evidence: null,
      sources: [],
      verified: false,
    },
  ],
  messaging: {
    headline: {
      current: { text: "Next week's rota, done before the lunch rush", sources: ["S1"] },
      verdict: "revise",
      proposed: "Café rotas, done before the lunch rush",
      rationale: "Names the audience and keeps the promise.",
    },
    subheadline: {
      current: { text: "Drag shifts into place and let staff swap shifts from their phones.", sources: ["S1"] },
      verdict: "keep",
      proposed: null,
      rationale: "Already concrete.",
    },
    primaryCta: { current: null, verdict: "insufficient_evidence", proposed: null, rationale: "" },
  },
};

export const fixtureCustomers: CustomerInsights = {
  segments: [
    {
      name: "Independent cafés with 2–5 locations",
      description: "Owner-operators who build rotas weekly.",
      whyTheyFit: "Rotas across sites are their weekly headache.",
      painPoints: ["Rota chaos"],
      buyingMotivations: [],
      adoptionDrivers: ["Free trial"],
      purchaseTriggers: ["Opening another location"],
      signals: [{ evidence: "Works with Square POS", sources: ["S1"], verified: true }],
      confidence: "high",
      howToValidate: "Interview five owners.",
    },
    {
      name: "Restaurant groups moving off spreadsheets",
      description: "Operations managers.",
      whyTheyFit: "Spreadsheets break at scale.",
      painPoints: [],
      buyingMotivations: [],
      adoptionDrivers: [],
      purchaseTriggers: ["A missed shift costing a service"],
      signals: [],
      confidence: "low",
      howToValidate: "Ask three managers.",
    },
  ],
  assumptions: ["Owners choose the tool themselves"],
};

export const fixtureProspect = prospectSchema.parse({
  domain: "cafeco.example", companyName: "CafeCo", websiteUrl: "https://cafeco.example/", description: "A café group operating several locations.",
  segment: "Independent cafés with 2–5 locations", useCase: "Coordinate weekly shifts and staff swaps across locations",
  whyItMightBenefit: "Its published workflow includes weekly shift planning, which a rota tool could support.",
  evidence: [{ quote: "Our managers schedule weekly shifts and staff swaps online.", url: "https://cafeco.example/operations", pageTitle: "Operations" }],
  signal: null, intent: "unknown", fit: "possible", fitReasons: ["Direct workflow"], approachRole: "Operations manager",
  publicContact: null, outreachAngle: "Shift planning", outreachDraft: "Your operations page describes weekly shift planning. Could Tidyshift help coordinate swaps across locations? [Your name]",
  sources: [{ url: "https://cafeco.example/operations", title: "Operations" }], researchedAt: "2026-12-12T00:00:00.000Z",
});

export function fixtureSnapshot(overrides: Partial<AnalysisSnapshot> = {}): AnalysisSnapshot {
  return {
    id: "6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70",
    submittedUrl: "tidyshift.example",
    normalizedUrl: "https://tidyshift.example/",
    domain: "tidyshift.example",
    status: "completed",
    currentStage: null,
    createdAt: "2026-12-12T09:00:00.000Z",
    completedAt: "2026-12-12T09:01:00.000Z",
    error: null,
    stages: [
      { id: "read_website", status: "completed", attempts: 1, startedAt: null, completedAt: null, error: null },
      { id: "understand_product", status: "completed", attempts: 1, startedAt: null, completedAt: null, error: null },
      { id: "identify_customers", status: "completed", attempts: 1, startedAt: null, completedAt: null, error: null },
      { id: "research_market", status: "unavailable", attempts: 0, startedAt: null, completedAt: null, error: null },
      { id: "discover_opportunities", status: "unavailable", attempts: 0, startedAt: null, completedAt: null, error: null },
      { id: "prepare_transformation", status: "unavailable", attempts: 0, startedAt: null, completedAt: null, error: null },
    ],
    sources: fixtureSources,
    screenshotUrl: null,
    homepage: {
      url: "https://tidyshift.example/",
      title: "Tidyshift — Shift scheduling for cafés",
      description: "Build next week's rota in minutes.",
      firstHeading: "Next week's rota, done before the lunch rush",
      screenshotUrl: null,
      extractedAt: "2026-12-12T09:00:30.000Z",
      hero: null,
    },
    profile: fixtureProfile,
    website: fixtureWebsite,
    customers: fixtureCustomers,
    coverage: null,
    research: null,
    persistence: "supabase",
    ...overrides,
  };
}
