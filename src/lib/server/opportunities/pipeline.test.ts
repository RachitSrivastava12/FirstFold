import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/server/app-error";
import { reserveDurably } from "@/lib/server/opportunities/budget";
import { assess, EVAL_WORLDS, page, type EvalWorld } from "@/lib/server/opportunities/eval/fixtures";
import { EVAL_OWNER, runOfflineEvaluation, scriptedWorld, seedAnalysis } from "@/lib/server/opportunities/eval/harness";
import { advanceOpportunityResearch, KIND, parseState, runOpportunityResearchToCompletion, startOpportunityResearch, toOpportunityView } from "@/lib/server/opportunities/pipeline";

/* SYNTHETIC fixtures and scripted providers only: no network. */

const [LINKWELL, MAILFORGE] = EVAL_WORLDS;

describe("offline evaluation on labelled fixtures", () => {
  for (const world of EVAL_WORLDS) {
    it(`produces the expected outcome for every labelled case (${world.id})`, async () => {
      const { rows, metrics } = await runOfflineEvaluation(world);
      const failures = rows.filter((row) => !row.pass).map((row) => `${row.label}: expected ${row.expected}, got ${row.actual}`);
      expect(failures).toEqual([]);
      expect(metrics.strategy.filter((check) => !check.pass)).toEqual([]);
      expect(metrics.attribution.verifiedQuotes).toBe(metrics.attribution.quotes);
    });
  }

  it("adapts sources to the product: no GitHub demand for a business product, GitHub demand for developer infrastructure", async () => {
    const business = await runOfflineEvaluation(LINKWELL);
    const developer = await runOfflineEvaluation(MAILFORGE);
    expect(business.result.strategy.archetype).toBe("business_saas");
    expect(business.result.plan.some((item) => item.provider === "github" && item.track === "demand")).toBe(false);
    expect(developer.result.strategy.archetype).toBe("developer_infrastructure");
    expect(developer.result.plan.some((item) => item.provider === "github" && item.track === "demand")).toBe(true);
  });

  it("finds potential customers without any public buying signal, and never claims they want to buy", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    const customers = result.opportunities.filter((item) => item.track === "customers");
    expect(customers.length).toBeGreaterThan(0);
    for (const item of customers) {
      expect(item.demand).toBeNull();
      expect(item.account).not.toBeNull();
      expect(item.uncertainties.join(" ")).toMatch(/not buying intent/);
      expect(item.subject.kind).toBe("company");
    }
    expect(result.limitations.join(" ")).toMatch(/workflow, not demand/);
  });

  it("only shows a contact route the organisation publishes on its own site", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    const routes = result.opportunities.flatMap((item) => (item.account?.contactRoute ? [item.account.contactRoute.value] : []));
    expect(routes).toEqual(["https://brightpath-agency.example/contact"]);
  });

  it("never passes on an audience size the page doesn't state", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    for (const item of result.opportunities.filter((entry) => entry.channel)) expect(item.channel!.audienceFit).not.toMatch(/\d/);
  });

  it("keeps only competitors their own site confirms", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    expect(result.competitors.map((item) => item.name)).toEqual(["Shortbird"]);
  });

  // Live SendURL benchmark 2026-12-13: one 429 on a competitor homepage left every competitor unprofiled.
  it("waits out a rate limit on a competitor read instead of dropping every profile", async () => {
    const { world, result } = await runOfflineEvaluation(LINKWELL, { throttleOnce: ["https://shortbird.example/"] });
    expect(world.calls.scrape.filter((url) => url === "https://shortbird.example/").length).toBeGreaterThanOrEqual(2);
    expect(result.competitors.find((item) => item.name === "Shortbird")?.profile).toBeTruthy();
  });

  it("reports metrics that reconcile with the result", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL, { limits: { secondPassSearches: 0 } });
    const { metrics } = result;
    expect(metrics.qualifiedOpportunities).toBe(result.opportunities.length);
    expect(Object.values(metrics.byLabel).reduce((sum, value) => sum + (value ?? 0), 0)).toBe(result.opportunities.length);
    expect(Object.values(metrics.byTrack).reduce((sum, value) => sum + (value?.qualified ?? 0), 0)).toBe(result.opportunities.length);
    expect(metrics.screenedOut + metrics.triagedOut + metrics.assessed + metrics.eligibleNotAssessed + metrics.repositoriesRejected + (metrics.rejectionReasons.fetch_failed ?? 0)).toBe(metrics.candidatesDiscovered);
    // strategy, competitor profiles, plan, triage, assessment batches (sources needing no page
    // read are assessed early, as their own batch), market synthesis
    expect(result.usage.llmCalls).toBe(9);
    expect(result.usage.actualUsd).toBeNull();
  });

  it("strips flattery from drafts, requires disclosure, and drafts only where a message fits", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    const drafted = result.opportunities.filter((item) => item.messageDraft);
    expect(drafted.length).toBeGreaterThan(0);
    for (const item of drafted) {
      expect(["reply_in_thread", "contact_company"]).toContain(item.action.kind);
      expect(item.messageDraft).not.toMatch(/amazing|as we discussed|great chatting|@/i);
      expect(item.messageDraft).toMatch(/founder of/);
    }
  });
});

describe("GitHub repository quality", () => {
  it("rejects an integration request in an exercise repository before any model time is spent", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL);
    const exercise = result.rejected.find((item) => item.url.includes("skills-integrate-mcp-with-copilot"));
    expect(exercise?.reason).toBe("inactive_project");
    expect(exercise?.detail).toMatch(/template/);
    expect(result.opportunities.find((item) => item.subject.name.includes("skills-integrate"))).toBeUndefined();
    expect(result.opportunities.find((item) => item.subject.name === "campaignkit/campaignkit")?.label).toBe("ready_to_pursue");
  });

  it("takes repository look-ups from the GitHub request pool, never adding requests", async () => {
    const { world, result } = await runOfflineEvaluation(LINKWELL, { limits: { githubSearches: 2, repoChecks: 3 } });
    expect(world.calls.github).toBeLessThanOrEqual(2);
    expect(result.usage.githubRequests).toBe(world.calls.github);
    expect(result.usage.repoChecks).toBeGreaterThanOrEqual(1);
  });

  it("does not assess GitHub candidates it couldn't check", async () => {
    const { world, result } = await runOfflineEvaluation(LINKWELL, { limits: { githubSearches: 1, repoChecks: 3 } });
    expect(world.calls.github).toBe(1);
    expect(result.usage.repoChecks).toBe(0);
    expect(result.opportunities.filter((item) => item.discoveredVia.provider === "github")).toEqual([]);
    for (const item of result.rejected.filter((entry) => entry.provider === "github" && entry.reason === "not_assessed")) expect(item.detail).toMatch(/GitHub request budget/);
  });
});

describe("Exa (optional provider)", () => {
  const NORTHWIND = "https://northwind-agency.example/";
  const withExa: EvalWorld = {
    ...LINKWELL,
    plan: {
      queries: [
        { track: "customers", angle: "segment_workflow", provider: "exa", segmentId: "S1", query: "a digital marketing agency that runs campaigns and monthly link reporting for retail clients", rationale: "Agencies by description." },
        ...LINKWELL.plan.queries,
      ],
    },
    exa: {
      "a digital marketing agency that runs campaigns and monthly link reporting for retail clients": [
        { url: NORTHWIND, title: "Northwind Agency" },
        // Same company the web search finds through another page.
        { url: "https://brightpath-agency.example/", title: "Brightpath Digital" },
      ],
    },
    pages: {
      ...LINKWELL.pages,
      [NORTHWIND]: page(NORTHWIND, "Northwind Agency", "# Northwind Agency\n\nNorthwind Agency runs campaigns for twenty retail clients. We build every campaign link by hand in a spreadsheet of UTM tags and send each client a monthly click report.", { links: ["https://northwind-agency.example/contact"], siteName: "Northwind Agency" }),
    },
    assessments: {
      ...LINKWELL.assessments,
      [NORTHWIND]: assess({
        relation: "customer_company",
        quote: "We build every campaign link by hand in a spreadsheet of UTM tags and send each client a monthly click report.",
        problem: "An agency builds campaign links by hand in a UTM spreadsheet and reports clicks monthly.",
        solvesStatedProblem: "yes",
        matchedCapabilityIds: ["K3", "K2"],
        fitExplanation: "Shared UTM templates and click analytics replace the spreadsheet.",
        organisationName: "Northwind Agency",
        decisionMakerRole: "Head of operations",
        outreachAngle: "They keep UTM tags in a spreadsheet.",
        action: "contact_company",
        actionSummary: "Contact them about the UTM spreadsheet.",
      }),
    },
  };

  it("is off unless it has both a key and a budget", async () => {
    for (const options of [{ exa: true }, { limits: { exaSearches: 2 } }]) {
      const { world, result } = await runOfflineEvaluation(withExa, options);
      expect(world.calls.exa).toEqual([]);
      expect(result.strategy.sources.find((source) => source.provider === "exa")?.tracks).toEqual([]);
      expect(result.usage.exaRequests).toBe(0);
    }
  });

  it("finds companies by description, replacing (not adding) web searches, and quotes only the page it read", async () => {
    // At the original 8-search budget the scripted plan fills every web slot, so Exa must replace one.
    const plain = await runOfflineEvaluation(withExa, { limits: { webSearches: 8 } });
    const { world, result } = await runOfflineEvaluation(withExa, { exa: true, limits: { webSearches: 8, exaSearches: 2 } });
    expect(world.calls.exa).toHaveLength(1);
    const [call] = world.calls.exa;
    expect(call.apiKey).toBe("scripted-exa-key");
    expect(call.body).toMatchObject({ type: "auto", category: "company", numResults: 8 });
    expect(call.body).not.toHaveProperty("contents");
    expect(call.body).not.toHaveProperty("startPublishedDate");
    // Never more searches in total than without Exa.
    expect(world.calls.web + world.calls.exa.length).toBeLessThanOrEqual(plain.world.calls.web);
    const northwind = result.opportunities.find((item) => item.subject.name === "Northwind Agency");
    expect(northwind).toMatchObject({ track: "customers", label: "strong_fit", discoveredVia: { provider: "exa" } });
    expect(northwind!.evidence[0]).toMatchObject({ provider: "exa", extractionMethod: "page_scrape" });
    expect(result.usage.exaRequests).toBe(1);
    expect(result.usage.estimatedUsd).toBeGreaterThan(plain.result.usage.estimatedUsd - 0.05);
    // The key is never stored anywhere in the result or state.
    expect(JSON.stringify(result)).not.toContain("scripted-exa-key");
  });

  it("keeps one candidate per company across providers", async () => {
    const { result } = await runOfflineEvaluation(withExa, { exa: true, limits: { exaSearches: 2 } });
    expect(result.rejected.find((item) => item.url === "https://brightpath-agency.example/")).toMatchObject({ reason: "duplicate" });
    expect(result.opportunities.filter((item) => item.subject.name === "Brightpath Digital")).toHaveLength(1);
  });

  it("finishes without Exa results when Exa rejects the key or is out of credits", async () => {
    for (const status of [401, 402]) {
      const { world, result } = await runOfflineEvaluation(withExa, { exa: true, exaStatus: status, limits: { exaSearches: 2 } });
      expect(world.calls.exa).toHaveLength(1);
      expect(result.opportunities.some((item) => item.subject.name === "Brightpath Digital")).toBe(true);
      expect(result.limitations.join(" ")).toMatch(status === 401 ? /Exa rejected its API key/ : /budget stopped some searches/);
    }
  });
});

describe("second pass", () => {
  const HARBOR = "https://harbor-studio.example/";
  const FOLLOW_UP = "agency client campaign link spreadsheet monthly click report";
  const withFollowUp: EvalWorld = {
    ...LINKWELL,
    refine: {
      queries: [
        // Repeats a pass-1 query: dropped.
        { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S1", query: LINKWELL.plan.queries[0].query, rationale: "Repeat." },
        { track: "customers", angle: "segment_workflow", provider: "web", segmentId: "S1", query: FOLLOW_UP, rationale: "The task itself, not the agency type." },
      ],
    },
    web: {
      ...LINKWELL.web,
      [FOLLOW_UP]: [
        { url: HARBOR, title: "Harbor Studio — campaign operations", description: "We run campaigns for retail clients.", position: 1 },
        // Already found in pass 1: never read or assessed again.
        ...LINKWELL.web[LINKWELL.plan.queries[0].query].slice(0, 1),
      ],
    },
    pages: {
      ...LINKWELL.pages,
      [HARBOR]: page(HARBOR, "Harbor Studio", "# Harbor Studio\n\nHarbor Studio runs campaigns for retail clients. Every campaign link is tagged by hand in a shared spreadsheet, and each client gets a monthly click report.", { links: ["https://harbor-studio.example/contact"], siteName: "Harbor Studio" }),
    },
    assessments: {
      ...LINKWELL.assessments,
      [HARBOR]: assess({
        relation: "customer_company",
        quote: "Every campaign link is tagged by hand in a shared spreadsheet, and each client gets a monthly click report.",
        problem: "An agency tags campaign links by hand in a spreadsheet and reports clicks monthly.",
        solvesStatedProblem: "yes",
        matchedCapabilityIds: ["K3", "K2"],
        fitExplanation: "Shared UTM templates and click analytics replace the spreadsheet.",
        organisationName: "Harbor Studio",
        action: "contact_company",
        actionSummary: "Contact them about the link spreadsheet.",
      }),
    },
  };

  it("runs targeted follow-up searches when the first pass finds too few prospects, without repeating queries or reads", async () => {
    const { world, result } = await runOfflineEvaluation(withFollowUp);
    expect(world.calls.llm.opportunity_refine).toBe(1);
    expect(result.opportunities.find((item) => item.subject.name === "Harbor Studio")).toMatchObject({ track: "customers", discoveredVia: { query: FOLLOW_UP } });
    // Pass-1 prospects stay in the result.
    const single = await runOfflineEvaluation(LINKWELL, { limits: { secondPassSearches: 0 } });
    for (const item of single.result.opportunities) expect(result.opportunities.some((other) => other.id === item.id)).toBe(true);
    // No page is read twice; no query runs twice.
    expect(new Set(world.calls.scrape).size).toBe(world.calls.scrape.length);
    expect(result.limitations.join(" ")).toMatch(/second pass ran 1 targeted search\b/);
    const { metrics } = result;
    expect(metrics.screenedOut + metrics.triagedOut + metrics.assessed + metrics.eligibleNotAssessed + metrics.repositoriesRejected + (metrics.rejectionReasons.fetch_failed ?? 0)).toBe(metrics.candidatesDiscovered);
    expect(metrics.qualifiedOpportunities).toBe(result.opportunities.length);
    expect(result.usage.estimatedUsd).toBeLessThan(0.7);
  });

  it("is skipped when turned off or when the first pass already found enough", async () => {
    const { world } = await runOfflineEvaluation(withFollowUp, { limits: { secondPassSearches: 0 } });
    expect(world.calls.llm.opportunity_refine).toBeUndefined();
  });
});

describe("partial failures and budgets", () => {
  it("finishes with partial results when a provider times out", async () => {
    const { result } = await runOfflineEvaluation(LINKWELL, { hnTimeout: true });
    expect(result.completeness).toBe("partial");
    expect(result.limitations.join(" ")).toMatch(/Hacker News searches failed/);
    expect(result.metrics.byProvider.hackernews?.failed).toBeGreaterThan(0);
    expect(result.opportunities.some((item) => item.track === "customers")).toBe(true);
  });

  it("finishes when GitHub is down", async () => {
    const { result } = await runOfflineEvaluation(MAILFORGE, { githubDown: true });
    expect(result.metrics.byProvider.github?.failed).toBeGreaterThan(0);
    expect(result.opportunities.some((item) => item.discoveredVia.provider === "github")).toBe(false);
  });

  it("stops at the model-call limit and reports the rest as not assessed", async () => {
    const { result, world } = await runOfflineEvaluation(LINKWELL, { limits: { llmCalls: 4 } });
    expect(Object.values(world.calls.llm).reduce((sum, count) => sum + count, 0)).toBe(4);
    expect(result.metrics.rejectionReasons.not_assessed).toBeGreaterThan(0);
    expect(result.limitations.join(" ")).toMatch(/model budget/);
    expect(result.completeness).toBe("partial");
  });

  it("keeps verified results when the spend budget refuses candidate screening, instead of failing the run", async () => {
    // Live benchmark 2026-12-13: the dollar budget ran out at a second-pass triage and failed the run.
    const world = scriptedWorld(LINKWELL);
    const original = world.deps.llm!;
    world.deps.llm = (async (request: Parameters<typeof original>[0]) => {
      if (request.name === "candidate_triage") throw new AppError("budget_exceeded", "Run budget reached");
      return original(request);
    }) as typeof original;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(run?.status).toBe("completed");
    const view = toOpportunityView(run!);
    expect(view.result?.limitations.join(" ")).toMatch(/didn't allow screening every candidate/);
    expect(view.result?.opportunities.length).toBeGreaterThan(0);
  });

  it("finishes with what was verified when a later step keeps failing, instead of failing the run", async () => {
    // A failure after sources were assessed must not discard them (final audit, 2026-12-14).
    const world = scriptedWorld(LINKWELL);
    const original = world.deps.llm!;
    let assessments = 0;
    world.deps.llm = (async (request: Parameters<typeof original>[0]) => {
      if (request.name === "opportunity_assessment" && ++assessments > 1) throw new AppError("provider_busy", "Model unavailable");
      return original(request);
    }) as typeof original;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(run?.status).toBe("completed");
    const result = toOpportunityView(run!).result!;
    expect(result.completeness).toBe("partial");
    expect(result.limitations.join(" ")).toMatch(/everything verified up to that point/);
    expect(result.metrics.assessed).toBeGreaterThan(0);
  });

  it("fails the run (so the allowance is returned) when a step fails before anything was verified", async () => {
    const world = scriptedWorld(LINKWELL);
    const original = world.deps.llm!;
    world.deps.llm = (async (request: Parameters<typeof original>[0]) => {
      if (request.name === "opportunity_assessment") throw new AppError("provider_busy", "Model unavailable");
      return original(request);
    }) as typeof original;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(run?.status).toBe("failed");
  });

  it("counts failed model attempts against the cap", async () => {
    const { result, world } = await runOfflineEvaluation(LINKWELL, { modelFailures: 1, limits: { secondPassSearches: 0 } });
    const sent = Object.values(world.calls.llm).reduce((sum, count) => sum + count, 0);
    expect(result.usage.llmCalls).toBe(sent);
    expect(sent).toBe(10);
  });

  it("makes no web calls when the web budget is zero", async () => {
    // Competitor pages have their own allowance, so turning off page reads means zeroing both.
    const { world, result } = await runOfflineEvaluation(LINKWELL, { limits: { webSearches: 0, scrapes: 0, competitorChecks: 0, pricingReads: 0 } });
    expect(world.calls.web).toBe(0);
    expect(world.calls.scrape).toEqual([]);
    expect(result.opportunities.some((item) => item.track === "demand")).toBe(true);
  });

  it("keeps the cap when a crashed worker already spent part of it", async () => {
    const world = scriptedWorld(LINKWELL, { limits: { webSearches: 3 } });
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    // A worker sent two searches, then died before saving its state.
    for (let index = 0; index < 2; index += 1) expect(await reserveDurably(world.store, run!.runId!, "web_search", 3)).toBe(true);
    await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(world.calls.web).toBe(1);
  });

  it("refuses to spend when the spend ledger isn't available", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    // Simulates a database without the spend-ledger migration.
    const getResearch = world.store.getResearch.bind(world.store);
    world.store.getResearch = async (...args) => {
      const run = await getResearch(...args);
      return run && { ...run, runId: null };
    };
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(run?.status).toBe("failed");
    expect(run?.error).toMatchObject({ code: "config_missing", retryable: false });
    expect(world.calls.llm).toEqual({});
    expect(world.calls.web).toBe(0);
  });

  it("fails clearly (and retryably) when every search fails", async () => {
    const world = scriptedWorld(MAILFORGE, { hnTimeout: true, githubDown: true, limits: { webSearches: 0 } });
    const id = await seedAnalysis(world.store, MAILFORGE);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(run?.status).toBe("failed");
    expect(toOpportunityView(run!).error).toMatchObject({ retryable: true });
  });
});

describe("continuation and execution safety", () => {
  it("runs one step per call and resumes from persisted state", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    const phases: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const run = await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
      phases.push(toOpportunityView(run!).phase);
      if (run?.status === "completed") break;
    }
    // Competitor profiling runs alongside the searches, so planning follows the strategy directly.
    expect(phases).toEqual(["plan", "search", "triage", "read", "assess", "done"]);
    expect(world.calls.llm.research_strategy).toBe(1);
  });

  it("prevents duplicate execution when two requests advance at once", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    await Promise.all([advanceOpportunityResearch(world.deps, id, EVAL_OWNER), advanceOpportunityResearch(world.deps, id, EVAL_OWNER)]);
    expect(world.calls.llm.research_strategy).toBe(1);
  });

  it("recovers after a worker dies mid-step once its lease expires", async () => {
    let now = Date.parse("2026-12-12T00:00:00Z");
    const world = scriptedWorld(LINKWELL);
    const { MemoryAnalysisStore } = await import("@/lib/server/store/memory");
    const store = new MemoryAnalysisStore(() => new Date(now));
    world.deps.store = store;
    world.deps.clock = () => now;
    const id = await seedAnalysis(store, LINKWELL);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    const stale = await store.claimResearch(id, KIND, 75, 3);
    expect(stale).not.toBeNull();
    await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
    expect(world.calls.llm.research_strategy).toBeUndefined();
    now += 76_000;
    const run = await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
    expect(world.calls.llm.research_strategy).toBe(1);
    expect(run?.status).toBe("queued");
    expect(await store.saveResearch(id, KIND, stale!, { status: "queued", step: "plan", state: {}, result: null, resultVersion: null, error: null, resetAttempts: true })).toBe(false);
  });

  it("retries a transient failure, keeps progress, and gives up after the attempt limit", async () => {
    const world = scriptedWorld(LINKWELL, { limits: { llmCalls: 20 } });
    const original = world.deps.llm!;
    let planFailures = 0;
    world.deps.llm = (async (request: Parameters<typeof original>[0]) => {
      if (request.name === "opportunity_plan") {
        planFailures += 1;
        throw new AppError("provider_busy", "rate limited");
      }
      return original(request);
    }) as typeof original;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    // Three step attempts, each with one in-call retry.
    expect(planFailures).toBe(6);
    expect(world.calls.llm.research_strategy).toBe(1);
    expect(run?.status).toBe("failed");
    expect(run?.error).toMatchObject({ code: "provider_busy", retryable: true });
  });

  it("fails immediately, without retrying, when configuration is missing", async () => {
    const world = scriptedWorld(LINKWELL);
    let calls = 0;
    world.deps.llm = (async () => {
      calls += 1;
      throw new AppError("config_missing", "GEMINI_API_KEY is not set");
    }) as typeof world.deps.llm;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    expect(calls).toBe(1);
    expect(run?.status).toBe("failed");
    expect(run?.error?.retryable).toBe(false);
  });

  it("drops source bodies from stored state once complete", async () => {
    const { world, analysisId } = await runOfflineEvaluation(LINKWELL);
    const run = await world.store.getResearch(analysisId, KIND);
    expect(Object.keys(parseState(run!.state)).sort()).toEqual(["startedAtMs", "usage"]);
    expect(JSON.stringify(run!.result)).not.toContain("Visit us for seasonal menus");
  });

  it("reading results never calls a provider", async () => {
    const { world, analysisId } = await runOfflineEvaluation(LINKWELL);
    const before = JSON.stringify(world.calls);
    const run = await advanceOpportunityResearch(world.deps, analysisId, EVAL_OWNER);
    toOpportunityView(run!);
    expect(JSON.stringify(world.calls)).toBe(before);
  });

  it("asks for a re-run instead of showing a result from an older schema", () => {
    const view = toOpportunityView({
      analysisId: "a",
      kind: KIND,
      status: "completed",
      step: "done",
      stepAttempts: 0,
      leaseExpiresAt: null,
      leaseToken: null,
      state: {},
      result: { version: 1, opportunities: [] },
      error: null,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    } as never);
    expect(view.result).toBeNull();
    expect(view.error).toMatchObject({ title: "Research needs a re-run", retryable: true });
  });
});

describe("access and safety", () => {
  it("refuses another owner's analysis", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    await expect(startOpportunityResearch(world.deps, id, "f".repeat(64))).rejects.toMatchObject({ code: "not_found" });
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    await expect(advanceOpportunityResearch(world.deps, id, "f".repeat(64))).rejects.toMatchObject({ code: "not_found" });
    expect(world.calls.llm).toEqual({});
  });

  it("blocks private addresses with the real DNS-checked guard and never reads them", async () => {
    const world = scriptedWorld(LINKWELL);
    world.deps.assertSafeUrl = undefined;
    world.deps.lookup = async (hostname) => [{ address: hostname === "agency-corp.com" ? "10.0.0.5" : "93.184.216.34" }];
    world.deps.searchWeb = async () => [{ url: "https://agency-corp.com/services", title: "Services — Agency Corp", description: "We run campaigns for clients.", position: 1 }];
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    const result = toOpportunityView(run!).result!;
    expect(result.rejected.find((item) => item.url.includes("agency-corp.com"))?.reason).toBe("unsafe_url");
    expect(world.calls.scrape.some((url) => url.includes("agency-corp.com"))).toBe(false);
  });

  it("asks again without the time filter when web search returns only encoded redirects", async () => {
    const world = scriptedWorld(LINKWELL);
    const original = world.deps.searchWeb!;
    const filters: (string | undefined)[] = [];
    world.deps.searchWeb = (async (request: { query: string; tbs?: string }) => {
      filters.push(request.tbs);
      if (request.tbs) return [{ url: "https://google.com/goto?url=CAESZQHEIkXX", title: "x", description: "", position: 1 }];
      return original(request as Parameters<typeof original>[0]);
    }) as typeof world.deps.searchWeb;
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    const result = toOpportunityView(run!).result!;
    expect(filters.some((value) => value !== undefined)).toBe(true);
    // Opaque pages are retried without the filter while the search budget lasts; retries are budgeted searches.
    const filtered = filters.filter((value) => value !== undefined).length;
    // Only demand searches carry the time filter; the customers fixture has its own redirect.
    const opaque = result.rejected.filter((item) => item.reason === "opaque_redirect" && item.track === "demand").length;
    expect(opaque).toBeLessThan(filtered);
    expect(result.usage.firecrawlSearches).toBe(filters.length);
  });

  it("is rate limited per owner", async () => {
    const world = scriptedWorld(LINKWELL);
    const { fixtureWebsite } = await import("@/test/fixtures");
    const ids = [];
    for (let index = 0; index < 6; index += 1) {
      const { id } = await world.store.createOrReuse({ ownerHash: EVAL_OWNER, submittedUrl: `https://p${index}.linkwell.example`, normalizedUrl: `https://p${index}.linkwell.example/`, domain: `p${index}.linkwell.example`, dedupeWindowSeconds: 0 });
      await world.store.saveProfile(id, { profile: LINKWELL.profile, website: fixtureWebsite, usage: { provider: "gemini", model: "m", promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: null, attempts: 1 }, schemaVersion: 3 });
      ids.push(id);
    }
    for (const id of ids.slice(0, 5)) await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    await expect(startOpportunityResearch(world.deps, ids[5], EVAL_OWNER)).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("migration safety", () => {
  const sql = readFileSync("supabase/migrations/20261215000000_opportunity_research.sql", "utf8").replace(/--.*$/gm, "");
  it("is additive and grants nothing to client roles", () => {
    expect(sql).not.toMatch(/drop\s+(table|column)/i);
    expect(sql).not.toMatch(/\bdelete\b|\btruncate\b|\bupdate\s+public\./i);
    expect(sql).not.toMatch(/grant[^;]*\b(anon|authenticated)\b/i);
    expect(sql).toMatch(/check \(kind in \('prospects', 'market', 'opportunities'\)\)/);
  });

  it("adds the spend ledger additively: no drops, no client grants, deletes only the restarted run's ledger", () => {
    const ledger = readFileSync("supabase/migrations/20261216000000_research_spend_ledger.sql", "utf8").replace(/--.*$/gm, "");
    expect(ledger).not.toMatch(/drop\s+(table|column|function)/i);
    expect(ledger).not.toMatch(/grant[^;]*\b(anon|authenticated)\b/i);
    expect(ledger).not.toMatch(/\btruncate\b|\bupdate\s+public\.analyses/i);
    expect(ledger.match(/\bdelete\s+from\s+public\.(\w+)/gi)).toEqual(["delete from public.research_spend"]);
    expect(ledger).toMatch(/add column if not exists run_id uuid not null default gen_random_uuid\(\)/);
    expect(ledger).toMatch(/enable row level security/);
    expect(ledger).toMatch(/where s\.used < p_cap/);
  });
});

describe("named decision-makers from a company's own team page", () => {
  const BRIGHTPATH = "https://brightpath-agency.example/services";
  const TEAM = "https://brightpath-agency.example/team";
  const services = LINKWELL.pages[BRIGHTPATH] as Exclude<EvalWorld["pages"][string], "error">;
  const withTeam: EvalWorld = {
    ...LINKWELL,
    pages: {
      ...LINKWELL.pages,
      [BRIGHTPATH]: { ...services, links: [...services.links, TEAM, "https://elsewhere.example/team"] },
      [TEAM]: page(TEAM, "Our team — Brightpath Digital", "# Meet the team\n\nPriya Raman, Founder & CEO, started Brightpath in 2016 after a decade in retail marketing.\n\nTom Alvarez, Head of Client Reporting, runs the monthly reports every client receives.\n\nOur designers and strategists work across search, social and email.", { siteName: "Brightpath Digital" }),
    },
    teamPeople: {
      [TEAM]: [
        { name: "Priya Raman", role: "Founder & CEO", quote: "Priya Raman, Founder & CEO, started Brightpath in 2016" },
        { name: "Tom Alvarez", role: "Head of Client Reporting", quote: "Tom Alvarez, Head of Client Reporting, runs the monthly reports" },
        // Invented: not on the page. Must never reach the founder.
        { name: "Dana Whitfield", role: "VP Marketing", quote: "Dana Whitfield, VP Marketing" },
      ],
    },
  };

  it("adds only people the page names, with role, source and why they matter", async () => {
    const { world, result } = await runOfflineEvaluation(withTeam);
    expect(world.calls.scrape).toContain(TEAM);
    expect(world.calls.scrape).not.toContain("https://elsewhere.example/team");
    const prospect = result.opportunities.find((item) => item.subject.name === "Brightpath Digital")?.prospect;
    expect(prospect?.people.map((person) => [person.name, person.role, person.sourceUrl])).toEqual([
      ["Priya Raman", "Founder & CEO", TEAM],
      ["Tom Alvarez", "Head of Client Reporting", TEAM],
    ]);
    expect(prospect?.people[0].relevance).toMatch(/Leads the company/);
    expect(JSON.stringify(result)).not.toContain("Dana Whitfield");
  });

  it("keeps the company and its suggested role when the team page can't be read", async () => {
    const { result } = await runOfflineEvaluation({ ...withTeam, pages: { ...withTeam.pages, [TEAM]: "error" } });
    const item = result.opportunities.find((entry) => entry.subject.name === "Brightpath Digital");
    expect(item?.prospect?.people).toEqual([]);
    expect(item?.account?.decisionMakerRole).toBeTruthy();
    expect(result.limitations.join(" ")).toMatch(/Team pages .* couldn't be read/);
  });
});

describe("progressive results", () => {
  it("shows verified findings while the run continues, never unassessed candidates, and the final result reconciles", async () => {
    const world = scriptedWorld(LINKWELL, { limits: { secondPassSearches: 0 } });
    const id = await seedAnalysis(world.store, LINKWELL);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    const seen: Array<{ step: string; findings: string[]; pain: number }> = [];
    // Watch every mid-step save, as a polling browser would.
    const checkpoint = world.store.checkpointResearch!.bind(world.store);
    world.store.checkpointResearch = async (...args) => {
      const ok = await checkpoint(...args);
      const run = await world.store.getResearch(id, KIND);
      const view = toOpportunityView(run!);
      seen.push({ step: run!.step, findings: view.live?.findings.map((item) => item.subject.name) ?? [], pain: view.live?.pain.length ?? 0 });
      return ok;
    };
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER);
    const final = toOpportunityView(run!);
    expect(final.live).toBeNull();
    // Findings appeared before the run finished, some of them before page reads were done.
    expect(seen.some((entry) => entry.findings.length > 0)).toBe(true);
    expect(seen.find((entry) => entry.findings.length > 0)?.step).toBe("read");
    // Everything shown early is in the final result (nothing shown and then withdrawn here).
    const finalNames = new Set(final.result!.opportunities.map((item) => item.subject.name));
    for (const entry of seen) for (const name of entry.findings) expect(finalNames.has(name)).toBe(true);
    // Rejected candidates are never published, even provisionally.
    const rejected = new Set(final.result!.rejected.map((item) => item.title));
    for (const entry of seen) for (const name of entry.findings) expect(rejected.has(name)).toBe(false);
  });

  it("refuses a checkpoint from a worker that no longer holds the lease", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    const token = await world.store.claimResearch(id, KIND, 60, 3);
    expect(await world.store.checkpointResearch!(id, KIND, "not-the-token", { provisional: { at: "x", opportunities: [], pain: [] } })).toBe(false);
    expect(await world.store.checkpointResearch!(id, KIND, token!, { marker: 1 })).toBe(true);
    expect((await world.store.getResearch(id, KIND))?.state).toEqual({ marker: 1 });
  });
});
