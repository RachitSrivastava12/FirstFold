import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { LABEL_TEXT, REJECTION_LABELS, RESEARCH_TRACKS, TRACK_LABELS, type OpportunityResearch } from "@/lib/intelligence/opportunities";
import { DEFAULT_METER_PRICES, installMeter, type LedgerEntry, type Meter, type MeterCaps } from "@/lib/server/opportunities/eval/meter";
import { buildProductBrief } from "@/lib/server/opportunities/brief";
import { profileCompetitorsForEval, runOpportunityResearchToCompletion, toOpportunityView } from "@/lib/server/opportunities/pipeline";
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

/**
 * Named-prospect validation (approved 2026-12-13): four products, combined
 * ceiling $3 (estimate $2.50). Research limits per run: 12 paid searches (Exa
 * replaces up to 4 within that total), 8 HN, 5 GitHub, 32 research reads
 * (competitor homepages and pricing included), up to 20 model requests in all,
 * 20 free HN profile look-ups, $0.70 hard stop per run. Website analysis reads
 * (8) are metered separately.
 */
// GitHub is free: 8 searches plus 4 repository checks (the engine's defaults since 2026-12-13).
const FINAL_CAPS = { firecrawlSearches: 12, hnRequests: 8, githubRequests: 12, researchReads: 32, analysisReads: 8, modelRequests: 20, firecrawlCredits: 80, exaRequests: 4, hnProfileRequests: 20, budgetUsd: 0.7 };
const FINAL_RESEARCH = { webSearches: 12, hnSearches: 8, githubSearches: 8, scrapes: 32, sourcesAssessed: 56, exaSearches: 4, repoChecks: 4, competitorChecks: 5, pricingReads: 4 };
const PROSPECT_CRITERIA = [
  "Customer and demand results name a real person or organisation, verified on the cited page; nobody is invented.",
  "Every profile link was published by the prospect (own site, own platform page, or own HN profile); none is guessed.",
  "Active demand (asked in their own words) is never mixed up with inferred fit.",
  "Aim: 10 to 20 qualified named prospects where the evidence supports them (a quality target, not a quota).",
];
const MARKET_CRITERIA = [
  "Competitors are real alternatives a buyer would compare; capabilities and pricing are quoted verbatim from their own pages, or shown as not published.",
  "Pain points cite real public evidence; 'repeated' only with independent voices.",
  "Gaps are marked evidence or hypothesis honestly; experiments cite this research.",
];

const BENCHMARKS: Record<string, Benchmark> = {
  sendurl: {
    url: "https://sendurl.to",
    why: "B2B marketing and developer SaaS (links and campaign tooling). Earlier runs found builders and blog posts; this checks the customers and distribution tracks.",
    caps: FINAL_CAPS,
    research: FINAL_RESEARCH,
    engineeringCriteria: [...ENGINEERING_CRITERIA, ...PROSPECT_CRITERIA, "Strategy classifies it as business SaaS (developer audience allowed); no GitHub demand queries are planned."],
    commercialCriteria: [...COMMERCIAL_CRITERIA, ...MARKET_CRITERIA],
  },
  ratel: {
    url: "https://ratel.sh",
    why: "Developer infrastructure for AI agents. Production found 0 results in every category; checks the rebalanced developer budget, GitHub organisations, engineering posts and pain evidence.",
    caps: FINAL_CAPS,
    research: FINAL_RESEARCH,
    engineeringCriteria: [...ENGINEERING_CRITERIA, ...PROSPECT_CRITERIA, "Strategy classifies it as developer infrastructure; customers get the largest share of searches."],
    commercialCriteria: [...COMMERCIAL_CRITERIA, ...MARKET_CRITERIA],
  },
  trenchers: {
    url: "https://trenchers.ai",
    why: "Prosumer trading product: individual traders pay. Checks that prospects are actual individual traders found through their own public writing, with demand and communities secondary.",
    caps: FINAL_CAPS,
    research: FINAL_RESEARCH,
    engineeringCriteria: [...ENGINEERING_CRITERIA, ...PROSPECT_CRITERIA, "Strategy identifies individual traders as the payer (prosumer or consumer); customer segments describe kinds of traders, not companies."],
    commercialCriteria: [...COMMERCIAL_CRITERIA, "Competitors include real trading terminals/bots a trader would compare (not hardcoded).", ...MARKET_CRITERIA],
  },
  firstfold: {
    url: "https://firstfold-zeta.vercel.app",
    why: "This product: early-stage founders (indie and B2B) who need first customers. Checks individual founders and small teams found through their own public writing.",
    caps: FINAL_CAPS,
    research: FINAL_RESEARCH,
    engineeringCriteria: [...ENGINEERING_CRITERIA, ...PROSPECT_CRITERIA],
    commercialCriteria: [...COMMERCIAL_CRITERIA, ...MARKET_CRITERIA],
  },
  resend: {
    url: "https://resend.com",
    why: "Developer infrastructure (transactional email API). Checks that the strategy switches to developer sources: HN and GitHub for demand, integrations for distribution.",
    caps: FINAL_CAPS,
    research: FINAL_RESEARCH,
    engineeringCriteria: [...ENGINEERING_CRITERIA, ...PROSPECT_CRITERIA, "Strategy classifies it as developer infrastructure; HN and GitHub are used for demand.", "Self-hosting requirements are rejected for a managed service."],
    commercialCriteria: [...COMMERCIAL_CRITERIA, ...MARKET_CRITERIA],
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
    // A retry passes what is left of the product's approved ceiling; it can only lower the cap.
    const remaining = Number(process.env.EVAL_BUDGET_USD);
    const budgetUsd = Number.isFinite(remaining) && remaining > 0 ? Math.min(remaining, benchmark.caps.budgetUsd) : benchmark.caps.budgetUsd;
    const caps = { ...benchmark.caps, budgetUsd, prices: DEFAULT_METER_PRICES };
    // Every limit, the money ceiling included, is in force before the first request.
    const meter = installMeter(caps);
    const started = Date.now();
    mkdirSync(".eval-output", { recursive: true });
    const checkpointPath = `.eval-output/${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.checkpoint.json`;

    // First-minute timeline: when each piece of founder-visible information became available.
    const timeline: Record<string, number> = {};
    const mark = (key: string) => { if (timeline[key] === undefined) timeline[key] = Date.now() - started; };
    let watch: { store: MemoryAnalysisStore; id: string; owner: string } | null = null;
    const observe = async () => {
      if (!watch) return;
      const record = await watch.store.getForOwner(watch.id, watch.owner).catch(() => null);
      for (const stage of record?.stages ?? []) if (stage.status === "completed") mark(`stage:${stage.stage}`);
      const intelligence = await watch.store.getIntelligence(watch.id).catch(() => null);
      if (intelligence?.profile) mark("productUnderstanding");
      if (intelligence?.website?.fixes.length) mark("websiteFix");
      if (intelligence?.customers?.segments?.length) mark("customerSegments");
      const run = await watch.store.getResearch(watch.id, "opportunities").catch(() => null);
      if (run) {
        const view = toOpportunityView(run);
        if (view.live?.strategy) mark("researchStrategy");
        if ((view.live?.competitors ?? []).length) mark("firstVerifiedCompetitor");
        if (view.progress.sourcesAssessed > 0) mark("firstSourceAssessed");
      }
    };

    const checkpoint = () => {
      void observe();
      writeFileSync(checkpointPath, JSON.stringify({
        benchmark: name,
        timeline,
        elapsedMs: Date.now() - started,
        meter: {
          totals: meter.totals(),
          refusals: meter.refusals,
          ledger: meter.ledger,
        },
      }, null, 2));
    };

    checkpoint();
    const checkpointTimer = setInterval(checkpoint, 1000);
    try {
      const website = await resolveSafeWebsite(benchmark.url);
      const store = new MemoryAnalysisStore();
      const owner = "a".repeat(64);
      const { id } = await store.createOrReuse({ ownerHash: owner, submittedUrl: benchmark.url, normalizedUrl: website.url, domain: website.hostname, dedupeWindowSeconds: 0 });
      watch = { store, id, owner };

      // Competitor-only retry: reuse the product profile an earlier run of this benchmark saved, and search nothing.
      const reuse = process.env.EVAL_REUSE_PROFILE;
      if (reuse) {
        const saved = JSON.parse(readFileSync(reuse, "utf8"));
        if (saved.benchmark?.url !== benchmark.url || !saved.profile) throw new Error(`${reuse} is not a saved run of ${benchmark.url}`);
        await store.saveProfile(id, { profile: saved.profile, website: saved.website ?? null, usage: { provider: "gemini", model: "reused", promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null, attempts: 0 }, schemaVersion: 3 });
      }
      meter.setPhase("analysis");
      for (let index = 0; !reuse && index < 6; index += 1) {
        const response = await advanceAnalysis({ store, budgetMs: 55_000 }, id, owner);
        if (response.analysis.status === "completed" || response.analysis.status === "failed") break;
      }
      const analysisMs = Date.now() - started;
      const intelligence = await store.getIntelligence(id);
      if (!intelligence.profile) throw new Error(`Website analysis did not produce a product profile. Ledger: ${JSON.stringify(meter.ledger)}`);

      meter.setPhase("research");
      const modelLeft = caps.modelRequests - meter.totals().modelRequests;
      const competitorsOnly = reuse ? { webSearches: 0, hnSearches: 0, githubSearches: 0, exaSearches: 0, repoChecks: 0 } : {};
      const limits = { ...benchmark.research, ...competitorsOnly, llmCalls: Math.max(3, modelLeft), hardBudgetUsd: Math.max(0, caps.budgetUsd - meter.totals().estimatedUsd) };
      const researchStarted = Date.now();
      const run = await runOpportunityResearchToCompletion({ store, limits, bypassCache: true }, id, owner);
      const view = toOpportunityView(run!);
      const researchMs = Date.now() - researchStarted;

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      mkdirSync(".eval-output", { recursive: true });
      const base = `.eval-output/${name}-${stamp}`;
      const totals = meter.totals();
      await observe();
      writeFileSync(`${base}.json`, JSON.stringify({ benchmark, timeline, analysisMs, researchMs, totalMs: Date.now() - started, limits, meter: { totals, refusals: meter.refusals, ledger: meter.ledger }, profile: intelligence.profile, website: intelligence.website, customers: intelligence.customers, view }, null, 2));
      if (view.result) writeFileSync(`${base}.md`, liveReport(benchmark, view.result, { analysisMs, researchMs, totals, refusals: meter.refusals, ledger: meter.ledger }));
      console.log(`Report: ${base}.md\nData:   ${base}.json\nMeter: ${JSON.stringify(totals)}\nRefusals: ${meter.refusals.length}`);
      if (!view.result) throw new Error(`Research failed: ${JSON.stringify(view.error)}`);
    } finally {
      clearInterval(checkpointTimer);
      try {
        checkpoint();
      } finally {
        meter.restore();
      }
    }
  });

  // Re-profiles the competitors a saved run verified, when that run's profiling failed (approved retries only).
  it.skipIf(!process.env.EVAL_COMPETITORS_FROM)("re-profiles a saved run's competitors within the remaining budget", async () => {
    process.loadEnvFile?.(".env.local");
    const from = process.env.EVAL_COMPETITORS_FROM!;
    const saved = JSON.parse(readFileSync(from, "utf8"));
    const remaining = Number(process.env.EVAL_BUDGET_USD);
    if (!(remaining > 0 && remaining <= 0.7)) throw new Error("Set EVAL_BUDGET_USD to what is left of the approved ceiling.");
    const meter = installMeter({ ...FINAL_CAPS, firecrawlSearches: 0, exaRequests: 0, hnRequests: 0, githubRequests: 0, researchReads: 10, modelRequests: 2, budgetUsd: remaining, prices: DEFAULT_METER_PRICES });
    const started = Date.now();
    try {
      const store = new MemoryAnalysisStore();
      const owner = "b".repeat(64);
      const website = await resolveSafeWebsite(saved.benchmark.url);
      const { id } = await store.createOrReuse({ ownerHash: owner, submittedUrl: saved.benchmark.url, normalizedUrl: website.url, domain: website.hostname, dedupeWindowSeconds: 0 });
      await store.startResearch(id, "opportunities");
      const runKey = (await store.getResearch(id, "opportunities"))!.runId!;
      meter.setPhase("research");
      const brief = buildProductBrief({ domain: website.hostname, profile: saved.profile, customers: null, founder: null });
      const competitors = saved.view.result.competitors.map((item: Record<string, unknown>) => ({ ...item, profile: undefined }));
      const out = await profileCompetitorsForEval({ store, bypassCache: true, limits: { ...FINAL_RESEARCH, llmCalls: 2, hardBudgetUsd: remaining } }, id, runKey, brief, competitors);
      const base = from.replace(/\.json$/, "") + "-competitors";
      writeFileSync(`${base}.json`, JSON.stringify({ from, ms: Date.now() - started, meter: { totals: meter.totals(), refusals: meter.refusals, ledger: meter.ledger }, ...out }, null, 2));
      console.log(`Competitors: ${base}.json\nMeter: ${JSON.stringify(meter.totals())}`);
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
        ...(item.prospect
          ? [
              `- Prospect: ${item.prospect.kind}, basis ${item.prospect.basis}${item.prospect.description ? `; ${item.prospect.description}` : ""}; website ${item.prospect.website ?? "none"}`,
              `- Profiles: ${item.prospect.profiles.map((profile) => `${profile.kind} ${profile.url} (${profile.verifiedVia})`).join(", ") || "none published"}`,
              ...(item.prospect.people.length ? [`- People named on their site: ${item.prospect.people.map((person) => `${person.name}${person.role ? ` (${person.role})` : ""}`).join("; ")}`] : []),
            ]
          : []),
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
  const market = result.market;
  lines.push("## Competitor profiles");
  for (const item of result.competitors) {
    const profile = item.profile;
    if (!profile) { lines.push(`- ${item.name}: no profile`); continue; }
    lines.push(
      `### ${item.name} (${item.kind}) ${item.url ?? ""}`,
      `- Pages read: ${profile.pagesRead.join(", ") || "none"}`,
      `- Audience: ${profile.audience ? `"${profile.audience.text}" (${profile.audience.url})` : "not stated"}`,
      ...profile.capabilities.map((cap) => `- Capability ${cap.name}: "${cap.quote.text}" (${cap.quote.url})`),
      `- Pricing: ${profile.pricing.model}; ${profile.pricing.summary ?? "no summary"}${profile.pricing.quote ? `; quote "${profile.pricing.quote.text}" (${profile.pricing.quote.url})` : ""}`,
      `- Shared capabilities: ${profile.sharedCapabilities.join("; ") || "none"}`,
      "- **Manual judgement:** ",
    );
  }
  lines.push("", "## Market synthesis");
  if (!market) lines.push("- none produced");
  else {
    lines.push("### Pain points");
    for (const item of market.painPoints) lines.push(`- [${item.frequency}, ${item.independentSources} sources, ${item.addressed}] ${item.problem}: ${item.note}`, ...item.evidence.map((ev) => `  - "${ev.excerpt}" (${ev.url})`));
    lines.push("### Gaps", ...market.gaps.map((gap) => `- [${gap.basis}] ${gap.observation} (supports: ${gap.supports.join("; ")})`));
    lines.push("### Experiments", ...market.experiments.map((exp) => `- ${exp.title}: ${exp.what} Why: ${exp.why} Who: ${exp.who} How: ${exp.how} Metric: ${exp.metric} (supports: ${exp.supports.join("; ")})`));
    lines.push("### Limitations", ...market.limitations.map((text) => `- ${text}`));
  }
  lines.push(
    "",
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
