import { beforeEach, describe, expect, it, vi } from "vitest";
import { STAGE_LEASE_SECONDS } from "@/lib/analysis/stages";
import type { CustomerInsights, LlmUsage, ProductProfile } from "@/lib/intelligence/schema";
import { AppError } from "@/lib/server/app-error";
import type { ExtractedSource } from "@/lib/server/extraction/website";
import { advanceAnalysis, createAnalysis, getAnalysis, type PipelineDeps } from "@/lib/server/pipeline/service";
import { hashSessionToken } from "@/lib/server/session";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { fixtureWebsite } from "@/test/fixtures";
import type { LookupFn } from "@/lib/server/url-safety";

const OWNER = hashSessionToken("A".repeat(43));
const STRANGER = hashSessionToken("B".repeat(43));
const IP = "ip-hash";
const publicDns: LookupFn = async () => [{ address: "93.184.216.34" }];
const usage: LlmUsage = { provider: "gemini", model: "gemini-3.1-flash-lite", promptTokens: 10, completionTokens: 10, totalTokens: 20, costUsd: 0.001, attempts: 1 };

const source: ExtractedSource = {
  key: "S1",
  url: "https://acme.io/",
  pageType: "homepage",
  title: "Acme",
  description: null,
  headings: [],
  content: "Acme sends invoices for freelancers.",
  statusCode: 200,
  screenshotUrl: "https://cdn.example.com/s.png",
  extractedAt: "2026-12-12T00:00:00.000Z",
  truncated: false,
};

const unknown = { value: null, basis: "unknown" as const, evidence: null, sources: [], verified: false };
const profile: ProductProfile = {
  websiteUrl: "https://acme.io/",
  productName: { value: "Acme", basis: "observed", evidence: "Acme", sources: ["S1"], verified: true },
  description: { value: "Invoicing for freelancers", basis: "observed", evidence: "sends invoices for freelancers", sources: ["S1"], verified: true },
  category: unknown,
  valueProposition: unknown,
  primaryProblem: unknown,
  secondaryProblems: [],
  capabilities: [],
  targetAudience: unknown,
  businessModel: unknown,
  pricing: unknown,
  currentPositioning: unknown,
  differentiators: [],
  companyClaims: [],
  useCases: [],
  adoptionDrivers: [],
  monetisationFeatures: [],
  underservedUseCases: [],
  positioningExperiments: [],
  pricingPlans: [],
  callsToAction: [],
  messagingWeaknesses: [],
  missingInformation: [],
  positioningRecommendation: { recommendation: "Say who it's for.", rationale: "", howToValidate: "", sources: [] },
  uncertainties: [],
};
const customers: CustomerInsights = {
  segments: [
    {
      name: "Freelance designers",
      description: "Solo",
      whyTheyFit: "Invoices",
      painPoints: [],
      buyingMotivations: [],
      adoptionDrivers: [],
      purchaseTriggers: [],
      signals: [],
      confidence: "medium",
      howToValidate: "Ask",
    },
  ],
  assumptions: [],
};

let clock: number;
let store: MemoryAnalysisStore;
let deps: PipelineDeps & {
  extract: ReturnType<typeof vi.fn>;
  generateProfile: ReturnType<typeof vi.fn>;
  generateCustomers: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  clock = Date.parse("2026-12-12T12:00:00Z");
  store = new MemoryAnalysisStore(() => new Date(clock));
  deps = {
    store,
    lookup: publicDns,
    now: () => clock,
    log: () => {},
    extract: vi.fn().mockResolvedValue({ sources: [source], skippedPages: [] }),
    generateProfile: vi.fn().mockResolvedValue({ profile, website: fixtureWebsite, usage }),
    generateCustomers: vi.fn().mockResolvedValue({ customers, usage }),
  };
});

async function start(url = "acme.io", owner = OWNER) {
  return createAnalysis(deps, { url, ownerHash: owner, ipHash: IP });
}

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
    return "ok";
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}

describe("creating an analysis", () => {
  it("creates a queued analysis with three real stages and three unavailable ones", async () => {
    const { id, reused } = await start("https://www.acme.io");
    expect(reused).toBe(false);
    const snapshot = await getAnalysis(deps, id, OWNER);
    expect(snapshot).toMatchObject({ status: "queued", domain: "acme.io", normalizedUrl: "https://www.acme.io/", profile: null });
    expect(snapshot.stages.map((stage) => stage.status)).toEqual(["pending", "pending", "pending", "unavailable", "unavailable", "unavailable"]);
  });

  it("reuses the same analysis for an accidental double submit", async () => {
    const first = await start();
    const second = await start("https://acme.io/");
    expect(second).toEqual({ id: first.id, reused: true });
  });

  it("does not share analyses between owners when deduplicating", async () => {
    const mine = await start();
    const theirs = await start("acme.io", STRANGER);
    expect(theirs.id).not.toBe(mine.id);
  });

  it("starts fresh after the dedupe window", async () => {
    const first = await start();
    clock += 11 * 60 * 1000;
    expect((await start()).id).not.toBe(first.id);
  });

  it("rejects unsafe URLs before creating anything", async () => {
    expect(await codeOf(start("http://127.0.0.1"))).toBe("unsafe_url");
    const privateDns: LookupFn = async () => [{ address: "10.0.0.1" }];
    expect(await codeOf(createAnalysis({ ...deps, lookup: privateDns }, { url: "intranet-alias.com", ownerHash: OWNER, ipHash: IP }))).toBe(
      "unsafe_url",
    );
  });

  it("rate limits per session", async () => {
    // Different pages of one product: one workspace, so only the rate limit applies.
    for (let i = 0; i < 5; i += 1) await start(`site${i}.acme.io`);
    expect(await codeOf(start("site6.acme.io"))).toBe("rate_limited");
  });

  it("enforces the global daily cost ceiling", async () => {
    vi.stubEnv("ANALYSIS_LIMIT_GLOBAL_DAILY", "1");
    await start("one.com");
    expect(await codeOf(start("two.com", STRANGER))).toBe("budget_exceeded");
    vi.unstubAllEnvs();
  });
});

describe("ownership and access control", () => {
  it("hides an analysis from anyone but its owner", async () => {
    const { id } = await start();
    expect(await codeOf(getAnalysis(deps, id, STRANGER))).toBe("not_found");
    expect(await codeOf(advanceAnalysis(deps, id, STRANGER))).toBe("not_found");
    expect(deps.extract).not.toHaveBeenCalled();
  });

  it("treats unknown IDs the same as other people's", async () => {
    expect(await codeOf(getAnalysis(deps, "00000000-0000-4000-8000-000000000000", OWNER))).toBe("not_found");
  });

  it("never exposes extracted page content or the owner in snapshots", async () => {
    const { id } = await start();
    const { analysis } = await advanceAnalysis(deps, id, OWNER);
    const json = JSON.stringify(analysis);
    expect(json).not.toContain(source.content);
    expect(json).not.toContain(OWNER);
    expect(analysis.sources).toEqual([{ key: "S1", url: "https://acme.io/", title: "Acme", pageType: "homepage", truncated: false }]);
  });
});

describe("advancing through stages", () => {
  it("runs one stage per request, revealing results progressively, until complete", async () => {
    const { id } = await start();

    let result = await advanceAnalysis(deps, id, OWNER);
    expect(result.outcome).toBe("ran");
    expect(result.analysis.stages[0].status).toBe("completed");
    expect(result.analysis.status).toBe("running");
    expect(result.analysis.currentStage).toBe("understand_product");
    expect(result.analysis.profile).toBeNull();
    expect(result.analysis.screenshotUrl).toBe(source.screenshotUrl);

    result = await advanceAnalysis(deps, id, OWNER);
    expect(result.analysis.stages[1].status).toBe("completed");
    expect(result.analysis.profile?.productName.value).toBe("Acme");
    expect(result.analysis.website).toEqual(fixtureWebsite);
    expect(result.analysis.homepage).toMatchObject({ url: "https://acme.io/", screenshotUrl: source.screenshotUrl });
    expect(result.analysis.customers).toBeNull();
    expect(deps.generateProfile).toHaveBeenCalledWith("https://acme.io/", [source], expect.anything());

    result = await advanceAnalysis(deps, id, OWNER);
    expect(result.analysis.status).toBe("completed");
    expect(result.analysis.completedAt).not.toBeNull();
    expect(result.analysis.customers?.segments).toHaveLength(1);
    expect(deps.generateCustomers).toHaveBeenCalledWith("https://acme.io/", profile, [source], expect.anything());

    result = await advanceAnalysis(deps, id, OWNER);
    expect(result.outcome).toBe("idle");
    expect(deps.extract).toHaveBeenCalledTimes(1);
  });

  it("only marks a stage complete when its operation succeeds", async () => {
    deps.extract.mockRejectedValueOnce(new AppError("blocked", "403"));
    const { id } = await start();
    const { analysis } = await advanceAnalysis(deps, id, OWNER);
    expect(analysis.status).toBe("failed");
    expect(analysis.stages[0]).toMatchObject({ status: "failed", error: { code: "blocked", retryable: true } });
    expect(deps.generateProfile).not.toHaveBeenCalled();
  });

  it("keeps earlier findings when a later stage fails (partial results)", async () => {
    deps.generateCustomers.mockRejectedValueOnce(new AppError("llm_failed", "502"));
    const { id } = await start();
    await advanceAnalysis(deps, id, OWNER);
    await advanceAnalysis(deps, id, OWNER);
    const { analysis } = await advanceAnalysis(deps, id, OWNER);
    expect(analysis.status).toBe("failed");
    expect(analysis.profile).not.toBeNull();
    expect(analysis.stages.map((stage) => stage.status).slice(0, 3)).toEqual(["completed", "completed", "failed"]);
  });

  it("retries a failed stage on request and then continues", async () => {
    deps.generateProfile.mockRejectedValueOnce(new AppError("invalid_output", "schema"));
    const { id } = await start();
    await advanceAnalysis(deps, id, OWNER);
    const failed = await advanceAnalysis(deps, id, OWNER);
    expect(failed.analysis.status).toBe("failed");

    // Without retry, nothing happens.
    expect((await advanceAnalysis(deps, id, OWNER)).outcome).toBe("idle");

    const retried = await advanceAnalysis(deps, id, OWNER, { retry: true });
    expect(retried.analysis.stages[1]).toMatchObject({ status: "completed", attempts: 2 });
    expect(retried.analysis.profile).not.toBeNull();
  });

  it("refuses to retry non-retryable failures", async () => {
    deps.extract.mockRejectedValueOnce(new AppError("dns_not_found", "nx"));
    const { id } = await start();
    await advanceAnalysis(deps, id, OWNER);
    const result = await advanceAnalysis(deps, id, OWNER, { retry: true });
    expect(result.outcome).toBe("idle");
    expect(deps.extract).toHaveBeenCalledTimes(1);
  });

  it("stops offering retries after the attempt limit", async () => {
    deps.extract.mockRejectedValue(new AppError("unreachable", "down"));
    const { id } = await start();
    await advanceAnalysis(deps, id, OWNER);
    await advanceAnalysis(deps, id, OWNER, { retry: true });
    const third = await advanceAnalysis(deps, id, OWNER, { retry: true });
    expect(third.analysis.stages[0]).toMatchObject({ attempts: 3, error: { retryable: false } });
    expect((await advanceAnalysis(deps, id, OWNER, { retry: true })).outcome).toBe("idle");
    expect(deps.extract).toHaveBeenCalledTimes(3);
  });

  it("never runs the same stage twice concurrently (two tabs)", async () => {
    let release: () => void = () => {};
    deps.extract.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ sources: [source], skippedPages: [] }))),
    );
    const { id } = await start();
    const first = advanceAnalysis(deps, id, OWNER);
    await vi.waitFor(() => expect(deps.extract).toHaveBeenCalledTimes(1));

    const second = await advanceAnalysis(deps, id, OWNER);
    expect(second.outcome).toBe("busy");
    expect(second.analysis.stages[0].status).toBe("running");

    release();
    expect((await first).analysis.stages[0].status).toBe("completed");
    expect(deps.extract).toHaveBeenCalledTimes(1);
  });

  it("recovers a stage whose request died, and discards the stale result", async () => {
    let release: () => void = () => {};
    deps.extract.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ sources: [source], skippedPages: [] }))),
    );
    const { id } = await start();
    const abandoned = advanceAnalysis(deps, id, OWNER);
    await vi.waitFor(() => expect(deps.extract).toHaveBeenCalledTimes(1));

    clock += (STAGE_LEASE_SECONDS + 1) * 1000;
    const recovered = await advanceAnalysis(deps, id, OWNER);
    expect(recovered.analysis.stages[0]).toMatchObject({ status: "completed", attempts: 2 });

    release();
    await abandoned;
    const snapshot = await getAnalysis(deps, id, OWNER);
    expect(snapshot.stages[0]).toMatchObject({ status: "completed", attempts: 2 });
  });

  it("surfaces missing provider credentials as a clear, non-retryable failure", async () => {
    deps.extract.mockRejectedValueOnce(new AppError("config_missing", "FIRECRAWL_API_KEY is not set"));
    const { id } = await start();
    const { analysis } = await advanceAnalysis(deps, id, OWNER);
    expect(analysis.error).toMatchObject({ code: "config_missing", retryable: false });
    expect(analysis.profile).toBeNull();
  });

  it("converts unexpected exceptions into a safe internal error", async () => {
    deps.generateProfile.mockRejectedValueOnce(new TypeError("cannot read properties of undefined"));
    const { id } = await start();
    await advanceAnalysis(deps, id, OWNER);
    const { analysis } = await advanceAnalysis(deps, id, OWNER);
    expect(analysis.error).toMatchObject({ code: "internal" });
    expect(JSON.stringify(analysis)).not.toContain("cannot read properties");
  });
});
