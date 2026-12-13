/**
 * Illustrative example data for the landing page.
 * Tidyshift and every business listed here are fictional.
 */

export const exampleProduct = {
  name: "Tidyshift",
  domain: "tidyshift.example",
  summary:
    "Shift scheduling for hospitality teams: build rotas, let staff swap shifts from their phones and track labour costs.",
} as const;

export const understandFacts = [
  { label: "Stated audience", value: "“Modern teams”", note: "Too broad to land with anyone" },
  { label: "Pricing found", value: "$29 / location / month", note: "Only on the pricing page" },
  { label: "Primary call to action", value: "Request a demo", note: "Heavy ask for a $29 product" },
  { label: "Positioning", value: "Generic", note: "Reads like most scheduling tools" },
] as const;

export const detectedFeatures = [
  "Drag-and-drop rotas",
  "Shift swaps",
  "Labour cost forecast",
  "Square POS sync",
  "Holiday requests",
] as const;

export const strongestSegment = {
  title: "Independent cafés with 2–5 locations",
  why: "Owners still build rotas in spreadsheets, turnover is high, and shift swaps happen weekly. They feel the pain Tidyshift already solves.",
} as const;

export type Fit = "Strong" | "Good";

export const customerMatches: ReadonlyArray<{
  name: string;
  detail: string;
  signal: string;
  source: string;
  fit: Fit;
  /** What the report suggests doing next (fictional). */
  next: string;
}> = [
  {
    name: "Harbour & Hearth Coffee",
    detail: "4 locations",
    signal: "Hiring six part-time baristas",
    source: "Job listing",
    fit: "Strong",
    next: "Ask how they’ll schedule six new part-timers across four cafés.",
  },
  {
    name: "Little Fern Bakehouse",
    detail: "3 locations",
    signal: "Owner posted about rota chaos over the holidays",
    source: "Public post",
    fit: "Strong",
    next: "Reply to the owner’s post about holiday rota chaos, saying you built Tidyshift.",
  },
  {
    name: "Northside Kitchen Co.",
    detail: "2 locations",
    signal: "Opening a second site in March",
    source: "Local news",
    fit: "Good",
    next: "Offer a set-up call before the second site opens in March.",
  },
];

export const conversionFindings = [
  {
    title: "The headline doesn't say who it's for",
    detail: "“Smart scheduling for modern teams” could describe any rota tool.",
  },
  {
    title: "Pricing hides behind a demo request",
    detail: "Café owners comparing tools at night won't book a call to learn the price.",
  },
  {
    title: "No sign it works with their till",
    detail: "Square sync exists but is buried four screens deep.",
  },
] as const;

export const productOpportunities = [
  {
    title: "Add Toast POS labour sync",
    detail: "Requested in public reviews of three competing tools.",
    priority: "High",
  },
  {
    title: "Approve shift swaps by text message",
    detail: "Managers in the target segment rarely open web dashboards mid-shift.",
    priority: "Medium",
  },
] as const;

export const headlineRewrite = {
  before: {
    headline: "Smart scheduling for modern teams.",
    subline: "Empower your workforce with an AI-driven platform that streamlines operations.",
    cta: "Request a demo",
  },
  after: {
    eyebrow: "For independent cafés with 2–5 locations",
    headline: "Next week’s rota, done before the lunch rush.",
    subline:
      "Drag shifts into place, let staff swap from their phones, and see labour costs before you publish.",
    cta: "Start free for 14 days",
    proof: "$29 per location · Works with Square",
  },
} as const;
