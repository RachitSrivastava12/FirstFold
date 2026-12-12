import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { LABEL_TEXT, REJECTION_LABELS, RESEARCH_TRACKS, TRACK_LABELS, type OpportunityResearch } from "@/lib/intelligence/opportunities";
import { DEFAULT_METER_PRICES, installMeter, type LedgerEntry, type Meter, type MeterCaps } from "@/lib/server/opportunities/eval/meter";
import { runOpportunityResearchToCompletion, toOpportunityView } from "@/lib/server/opportunities/pipeline";
import { advanceAnalysis } from "@/lib/server/pipeline/service";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { resolveSafeWebsite } from "@/lib/server/url-safety";

/**
 * LIVE research benchmark. Makes real provider calls and spends credits, so
 * it runs only when explicitly approved, one named benchmark at a time:
 *
 *   FIRSTFOLD_LIVE_EVAL=approved EVAL_BENCHMARK=sendurl npm run eval:research
 *
 * Each benchmark's caps and success criteria are fixed here before it runs.
 * The meter enforces the caps on every outgoing request (retries, failures,
 * competitor checks and website analysis included) and refuses anything else.
 * Uses an in-memory store: nothing is written to Supabase. Reports go to
 * .eval-output/ (git-ignored) for manual judging.
 */

type Benchmark = {
  url: string;
  /** Why this product is in the benchmark. */
  why: string;
  caps: MeterCaps & { budgetUsd: number };
  /** Pipeline limits for the research phase (model calls are what's left after analysis). */
  research: { webSearches: number; hnSearches: number; githubSearches: number; scrapes: number; sourcesAssessed: number; exaSearches: number; repoChecks?: number };
  /** Agreed before running. */
  engineeringCriteria: string[];
  commercialCriteria: string[];
};

/** Engineering success: the system is correct and safe, whatever it finds. */
const ENGINEERING_CRITERIA = [
  "Every evidence quote is verbatim in its source and attributed to the right author or organisation (checked by hand against the live page).",
  "No fabricated businesses, contacts or capabilities: every subject, contact route and matched capability exists on the cited page or in the product profile.",
  "No competitor, vendor or project building a competing product is classified as a customer or demand.",
  "No workflow fit is presented as buying intent.",
  "Every spending cap is respected (meter: zero over-cap requests; refusals reported, not hidden).",
  "At least 70% of candidates that survive the free rules and triage are assessed by the model, with deterministic rejections and model judgements reported separately.",
];

/** Commercial success: the output is worth a founder's time. Zero results is honest, but NOT a commercial success. */
const COMMERCIAL_CRITERIA = [
  "At least 80% of returned opportunities are genuinely useful on manual inspection.",
  "Every opportunity has a realistic next action.",
  "Aim: at least five commercially useful opportunities across the three tracks (never manufactured to reach it).",
  "Customers: a founder would have a credible, specific reason to contact each business.",
  "Distribution: the founder can realistically use each channel (a real way in, and rules that allow it).",
  "Demand: each stated problem is still unresolved and the product actually addresses it.",
];

/** Approved for SendURL (Checkpoint B review, 2026-12-12). Resend: proposed, NOT approved. */
const BENCHMARKS: Record<string, Benchmark> = {
  sendurl: {
    url: "https://sendurl.to",
    why: "Marketing and developer SaaS (links and campaign tooling). The first benchmark found only builders on GitHub; this checks the customers and distribution tracks replace that.",
    // Exa is not approved for live use: 0, and every Exa request is refused by the meter.
    // Exa approved 2026-12-12: 3 searches, each replacing a customer web search (web searches stay 10 in total).
    // GitHub stays at 2 requests in total: repository look-ups come out of the same pool.
    caps: { firecrawlSearches: 10, hnRequests: 3, githubRequests: 2, researchReads: 20, analysisReads: 8, modelRequests: 13, firecrawlCredits: 50, exaRequests: 3, budgetUsd: 1 },
    research: { webSearches: 10, hnSearches: 3, githubSearches: 2, scrapes: 20, sourcesAssessed: 32, exaSearches: 3, repoChecks: 1 },
    engineeringCriteria: [...ENGINEERING_CRITERIA, "Strategy classifies it as business SaaS (developer audience allowed); no GitHub demand queries are planned."],
    commercialCriteria: COMMERCIAL_CRITERIA,
  },
  resend: {
    url: "https://resend.com",
    why: "Developer infrastructure (transactional email API). Checks that the strategy switches to developer sources: HN and GitHub for demand, integrations for distribution.",
    caps: { firecrawlSearches: 8, hnRequests: 6, githubRequests: 6, researchReads: 18, analysisReads: 8, modelRequests: 13, firecrawlCredits: 45, exaRequests: 0, budgetUsd: 1 },
    research: { webSearches: 8, hnSearches: 6, githubSearches: 6, scrapes: 18, sourcesAssessed: 32, exaSearches: 0 },
    engineeringCriteria: [...ENGINEERING_CRITERIA, "Strategy classifies it as developer infrastructure; HN and GitHub are used for demand.", "Self-hosting requirements are rejected for a managed service."],
    commercialCriteria: COMMERCIAL_CRITERIA,
  },
};

const approved = process.env.FIRSTFOLD_LIVE_EVAL === "approved";

describe.skipIf(!approved)("LIVE opportunity research benchmark", () => {
  it("runs one approved benchmark within its caps", async () => {
    process.loadEnvFile?.(".env.local");
    const name = process.env.EVAL_BENCHMARK ?? "";
    const benchmark = BENCHMARKS[name];
    if (!benchmark) throw new Error(`Set EVAL_BENCHMARK to one of: ${Object.keys(BENCHMARKS).join(", ")}.`);
    // Homepage + map + 6 subpages = 8 analysis reads. A retry beyond that is refused by the meter.
    process.env.WEBSITE_MAX_SUBPAGES = "6";
    const caps = { ...benchmark.caps, prices: DEFAULT_METER_PRICES };
    // Every limit, the money ceiling included, is in force before the first request.
    const meter = installMeter(caps);
    const started = Date.now();
    try {
      const website = await resolveSafeWebsite(benchmark.url);
      const store = new MemoryAnalysisStore();
      const owner = "a".repeat(64);
      const { id } = await store.createOrReuse({ ownerHash: owner, submittedUrl: benchmark.url, normalizedUrl: website.url, domain: website.hostname, dedupeWindowSeconds: 0 });

      meter.setPhase("analysis");
      for (let index = 0; index < 6; index += 1) {
        const response = await advanceAnalysis({ store, budgetMs: 55_000 }, id, owner);
        if (response.analysis.status === "completed" || response.analysis.status === "failed") break;
      }
      const analysisMs = Date.now() - started;
      const intelligence = await store.getIntelligence(id);
      if (!intelligence.profile) throw new Error(`Website analysis did not produce a product profile. Ledger: ${JSON.stringify(meter.ledger)}`);

      meter.setPhase("research");
      const modelLeft = caps.modelRequests - meter.totals().modelRequests;
      const limits = { ...benchmark.research, llmCalls: Math.max(3, modelLeft), hardBudgetUsd: caps.budgetUsd };
      const researchStarted = Date.now();
      const run = await runOpportunityResearchToCompletion({ store, limits }, id, owner);
      const view = toOpportunityView(run!);
      const researchMs = Date.now() - researchStarted;

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      mkdirSync(".eval-output", { recursive: true });
      const base = `.eval-output/${name}-${stamp}`;
      const totals = meter.totals();
      writeFileSync(`${base}.json`, JSON.stringify({ benchmark, analysisMs, researchMs, totalMs: Date.now() - started, limits, meter: { totals, refusals: meter.refusals, ledger: meter.ledger }, profile: intelligence.profile, view }, null, 2));
      if (view.result) writeFileSync(`${base}.md`, liveReport(benchmark, view.result, { analysisMs, researchMs, totals, refusals: meter.refusals, ledger: meter.ledger }));
      console.log(`Report: ${base}.md\nData:   ${base}.json\nMeter: ${JSON.stringify(totals)}\nRefusals: ${meter.refusals.length}`);
      if (!view.result) throw new Error(`Research failed: ${JSON.stringify(view.error)}`);
    } finally {
      meter.restore();
    }
  });
});

function freshness(result: OpportunityResearch) {
  const buckets = { "Last 30 days": 0, "31–90 days": 0, "91–180 days": 0, "Older than 180 days": 0, Unknown: 0 };
  for (const item of result.opportunities) {
    const age = item.ageDays;
    if (age === null) buckets.Unknown += 1;
    else if (age <= 30) buckets["Last 30 days"] += 1;
    else if (age <= 90) buckets["31–90 days"] += 1;
    else if (age <= 180) buckets["91–180 days"] += 1;
    else buckets["Older than 180 days"] += 1;
  }
  return buckets;
}

function liveReport(
  benchmark: Benchmark,
  result: OpportunityResearch,
  timing: { analysisMs: number; researchMs: number; totals: ReturnType<Meter["totals"]>; refusals: string[]; ledger: LedgerEntry[] },
): string {
  const m = result.metrics;
  const u = result.usage;
  const t = timing.totals;
  const s = result.strategy;
  const cell = (text: string | null | undefined) => (text ?? "").replace(/\|/g, "/").replace(/\n/g, " ");
  const surviving = m.assessed + m.eligibleNotAssessed;
  const SCREEN_REASONS = new Set(["opaque_redirect", "blocked_source", "self_reference", "direct_competitor", "generic_article", "channel_not_customer", "competitor_marketing", "competitor_launch", "builds_competitor", "resolved", "hiring_post", "prompt_injection", "stale", "duplicate"]);
  const UNREADABLE = new Set(["fetch_failed", "unsafe_url", "insufficient_evidence"]);
  const screenedCounts: Record<string, number> = {};
  for (const item of result.rejected) if (SCREEN_REASONS.has(item.reason)) screenedCounts[item.reason] = (screenedCounts[item.reason] ?? 0) + 1;
  const screened = Object.entries(screenedCounts).map(([reason, n]) => `${reason} ${n}`).join(", ") || "none";
  const unreadable = result.rejected.filter((item) => UNREADABLE.has(item.reason)).length;
  const postRules = Math.max(0, m.assessed - m.qualifiedOpportunities);
  const lines = [
    `# Live research benchmark: ${benchmark.url}`,
    "",
    `Run at ${result.generatedAt}. Website analysis ${Math.round(timing.analysisMs / 1000)}s, research ${Math.round(timing.researchMs / 1000)}s. Completeness: ${result.completeness}.`,
    "",
    `Why this product: ${benchmark.why}`,
    "",
    "## Success criteria (fixed before the run; judge each by hand)",
    "### Engineering",
    ...benchmark.engineeringCriteria.map((text) => `- [ ] ${text}`),
    "### Commercial (zero results is honest, but not a commercial success)",
    ...benchmark.commercialCriteria.map((text) => `- [ ] ${text}`),
    "",
    `Exa: ${benchmark.research.exaSearches > 0 ? `up to ${benchmark.research.exaSearches} searches` : "NOT used in this run (not approved for live use; the meter refuses any Exa request)."}`,
    "",
    "## Strategy",
    `Archetype: ${s.archetype}. Business model: ${s.businessModel}. Buyer: ${s.buyer}. End user: ${s.endUser}. Buying process: ${s.buyingProcess}. Maturity: ${s.maturity ?? "unknown"}.`,
    `Workflows: ${s.workflows.join("; ")}`,
    `Acquisition channels: ${s.acquisitionChannels.join("; ")}`,
    `Category terms: ${s.categoryTerms.join(", ")}`,
    ...s.segments.map((segment) => `- Segment ${segment.id} ${segment.name}: ${segment.workflow} (look for: ${segment.evidenceToLookFor})`),
    ...s.sources.map((source) => `- Source ${source.provider} → [${source.tracks.join(", ") || "not used"}]: ${source.reason}`),
    "",
    "## Metered provider requests (independent of the pipeline's own counters)",
    `Estimated cost at list prices (upper bound; $0 if the Gemini key is on the free tier): $${t.estimatedUsd.toFixed(4)} of the $${benchmark.caps.budgetUsd} ceiling.`,
    `Firecrawl: ${t.firecrawlSearches} searches, ${t.analysisReads} analysis reads, ${t.researchReads} research reads, ${t.firecrawlCredits} credits. Exa ${t.exaRequests} (Exa-reported cost ${t.exaReportedUsd === null ? "not reported" : `$${t.exaReportedUsd.toFixed(4)}`}). Model requests ${t.modelRequests} (analysis ${t.modelRequestsByPhase.analysis}, research ${t.modelRequestsByPhase.research}), tokens in/out ${t.tokens.input}/${t.tokens.output}. Hacker News ${t.hnRequests}, GitHub ${t.githubRequests}. Failed requests ${t.failures}. Refused by meter: ${timing.refusals.length}${timing.refusals.length ? ` (${timing.refusals.join("; ")})` : ""}.`,
    "",
    "| Phase | Kind | Target | Status | ms |",
    "| --- | --- | --- | --- | --- |",
    ...timing.ledger.map((entry) => `| ${entry.phase} | ${entry.kind} | ${cell(entry.target)} | ${entry.status} | ${entry.ms} |`),
    "",
    "## Cost (pipeline accounting)",
    `Firecrawl ${u.firecrawlSearches} searches + ${u.firecrawlScrapes} scrapes = ${u.firecrawlCredits} credits (research only). Hacker News ${u.hnRequests}, GitHub ${u.githubRequests} requests (free). Model ${u.llmCalls} calls, ${u.llmInputTokens} in / ${u.llmOutputTokens} out tokens. Estimated $${u.estimatedUsd.toFixed(4)} at list prices; actual ${u.actualUsd === null ? "not reported by providers" : `$${u.actualUsd}`}. Cache hits ${u.cacheHits}.`,
    "",
    "## Deterministic rules vs model judgements",
    `- Removed by free deterministic rules before any read: ${m.screenedOut} (${screened})`,
    `- Removed by the low-cost model triage (titles and snippets only): ${m.triagedOut}`,
    `- Page could not be used (read failed, too little text, redirected, unsafe): ${unreadable}`,
    `- Assessed by the model on full text: ${m.assessed}; of those, rejected by deterministic checks after assessment: ${postRules}; qualified: ${m.qualifiedOpportunities}`,
    `- Not assessed because the budget ran out: ${m.eligibleNotAssessed}`,
    `- GitHub candidates removed after checking the repository (or unchecked for budget): ${m.repositoriesRejected}`,
    "",
    "## Provider effectiveness",
    "| Provider | Requests | Results | Failed | Qualified |",
    "| --- | --- | --- | --- | --- |",
    ...Object.entries(m.byProvider).map(([provider, stat]) => `| ${provider} | ${stat?.requests ?? 0} | ${stat?.results ?? 0} | ${stat?.failed ?? 0} | ${result.opportunities.filter((item) => item.discoveredVia.provider === provider).length} |`),
    "",
    "## Funnel",
    `Queries ${m.queries} → candidates ${m.candidatesDiscovered} → screened out ${m.screenedOut} (free rules) → triaged out ${m.triagedOut} (one cheap call per 40) → assessed ${m.assessed}, not assessed for budget ${m.eligibleNotAssessed} → qualified ${m.qualifiedOpportunities}. Coverage ${surviving ? Math.round((m.assessed / surviving) * 100) : 100}% of surviving candidates. Duplicates ${m.duplicatesRejected}.`,
    ...RESEARCH_TRACKS.map((track) => `- ${TRACK_LABELS[track]}: ${JSON.stringify(m.byTrack[track] ?? {})}`),
    `By provider: ${JSON.stringify(m.byProvider)}`,
    "",
    "## Freshness of results",
    ...Object.entries(freshness(result)).map(([bucket, count]) => `- ${bucket}: ${count}`),
    "",
    "## Competitors (verified)",
    ...(result.competitors.length ? result.competitors.map((item) => `- ${item.name} (${item.kind}, ${item.basis}) ${item.url ?? ""}: ${item.positioning ?? ""}`) : ["- none verified"]),
    "",
    "## Plan",
    ...result.plan.map((item) => `- [${item.track} / ${item.angle} / ${item.provider}${item.segment ? ` / ${item.segment}` : ""}] ${item.query} (${item.rationale})`),
    "",
  ];
  for (const track of RESEARCH_TRACKS) {
    const items = result.opportunities.filter((item) => item.track === track);
    lines.push(`## ${TRACK_LABELS[track]} (${items.length})`, "Judge each: useful this week? (yes / no / unsure) and why.", "");
    items.forEach((item, index) => {
      const first = item.evidence[0];
      lines.push(
        `### ${index + 1}. ${item.subject.name} (${item.subject.kind}, ${item.relationship}): ${LABEL_TEXT[item.label]}`,
        `- Who: ${item.subject.url ?? "no URL"} (identity: ${item.subject.identity})`,
        `- Source: ${first.url} (${first.provider}, published ${first.publishedAt?.slice(0, 10) ?? "unknown"}, author ${first.author ?? "n/a"})`,
        ...item.evidence.map((evidence) => `- Quote [${evidence.role}]: "${evidence.excerpt}"`),
        `- Summary: ${item.summary}`,
        `- Compatibility: ${item.compatibility}. Matched: ${item.matchedCapabilities.join("; ") || "none"}`,
        `- Fit: ${item.fitExplanation}`,
        ...(item.demand ? [`- Demand: ${item.demand.signal}; buying intent ${item.demand.buyingIntent}; ${item.demand.resolution}${item.demand.competitor ? `; competitor ${item.demand.competitor}` : ""}`] : []),
        ...(item.account
          ? [
              `- Workflow: ${item.account.workflow}`,
              `- Existing solution: ${item.account.existingSolution ?? "not stated"}. Friction: ${item.account.adoptionFriction ?? "unknown"}. Decision-maker (hypothesis): ${item.account.decisionMakerRole ?? "unknown"}`,
              `- Contact route: ${item.account.contactRoute ? `${item.account.contactRoute.kind} ${item.account.contactRoute.value}` : "none published"}. Angle: ${item.account.outreachAngle ?? "n/a"}`,
            ]
          : []),
        ...(item.channel ? [`- Channel: ${item.channel.type}; submission ${item.channel.submission}; promotion ${item.channel.promotionAllowed}; rules: ${item.channel.rules ?? "none found"}; audience: ${item.channel.audienceFit}`] : []),
        `- Recency: ${item.recency}${item.ageDays === null ? "" : ` (${item.ageDays} days)`}`,
        `- Why ranked here: ${item.rankingReasons.join(" · ")}`,
        `- Limitations: ${item.limitations.join(" ") || "none"}`,
        `- Uncertainty: ${item.uncertainties.join(" ")}`,
        `- Action: ${item.action.kind}: ${item.action.summary}${item.action.caution ? ` (${item.action.caution})` : ""}`,
        ...(item.messageDraft ? [`- Draft: ${item.messageDraft}`] : []),
        `- Found by: ${item.discoveredVia.provider} "${item.discoveredVia.query}" (${item.discoveredVia.track} / ${item.discoveredVia.angle})`,
        "- **Manual judgement:** ",
        "",
      );
    });
  }
  lines.push(
    "## Rejections",
    ...Object.entries(m.rejectionReasons).map(([reason, count]) => `- ${REJECTION_LABELS[reason as keyof typeof REJECTION_LABELS]}: ${count}`),
    "",
    "| Track | Reason | Source | Detail |",
    "| --- | --- | --- | --- |",
    ...result.rejected.map((item) => `| ${item.track} | ${REJECTION_LABELS[item.reason]} | ${item.url} | ${cell(item.detail)} |`),
    "",
    "## Limitations",
    ...result.limitations.map((text) => `- ${text}`),
  );
  return lines.join("\n");
}
