import { describe, expect, it, vi } from "vitest";
import { driveAndChain, isStalled, signWorkerClaim, verifyWorkerClaim, STALE_AFTER_MS } from "@/lib/server/opportunities/driver";
import { advanceOpportunityResearch } from "@/lib/server/opportunities/pipeline";
import { EVAL_OWNER, scriptedWorld, seedAnalysis } from "@/lib/server/opportunities/eval/harness";
import { EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { startOpportunityResearch } from "@/lib/server/opportunities/pipeline";
import { driveResearch } from "@/lib/server/opportunities/driver";

describe("signed worker hops", () => {
  const claim = { analysisId: "a", owner: "o", hop: 1, expires: Date.now() + 60_000 };

  it("accepts its own token and rejects tampered, expired or runaway ones", () => {
    const token = signWorkerClaim(claim);
    expect(verifyWorkerClaim(token)).toEqual(claim);
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...claim, owner: "attacker" })).toString("base64url");
    expect(verifyWorkerClaim(`${forged}.${signature}`)).toBeNull();
    // Change the first character to something it isn't, so the test never flakes.
    expect(verifyWorkerClaim(`${payload}.${signature[0] === "x" ? "y" : "x"}${signature.slice(1)}`)).toBeNull();
    expect(verifyWorkerClaim(signWorkerClaim({ ...claim, expires: Date.now() - 1 }))).toBeNull();
    expect(verifyWorkerClaim(signWorkerClaim({ ...claim, hop: 41 }))).toBeNull();
    expect(verifyWorkerClaim("")).toBeNull();
  });
});

describe("stall detection", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  it("treats an unleased, untouched queued run as stalled, and nothing else", () => {
    const old = new Date(now - STALE_AFTER_MS - 1).toISOString();
    expect(isStalled({ status: "queued", leaseExpiresAt: null, updatedAt: old }, now)).toBe(true);
    expect(isStalled({ status: "queued", leaseExpiresAt: new Date(now + 10_000).toISOString(), updatedAt: old }, now)).toBe(false);
    expect(isStalled({ status: "queued", leaseExpiresAt: null, updatedAt: new Date(now - 1_000).toISOString() }, now)).toBe(false);
    expect(isStalled({ status: "completed", leaseExpiresAt: null, updatedAt: old }, now)).toBe(false);
  });
});

describe("server-side driving", () => {
  it("runs a whole research run without a browser, across hops, and is idempotent once complete", async () => {
    const world = scriptedWorld(EVAL_WORLDS[0]);
    const id = await seedAnalysis(world.store, EVAL_WORLDS[0]);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    let outcome = "continue";
    for (let hop = 0; hop < 20 && outcome === "continue"; hop += 1) {
      outcome = await driveResearch({ ...world.deps }, id, EVAL_OWNER);
    }
    expect(outcome).toBe("completed");
    const run = await world.store.getResearch(id, "opportunities");
    expect(run?.status).toBe("completed");
    const calls = { ...world.calls.llm };
    expect(await driveResearch({ ...world.deps }, id, EVAL_OWNER)).toBe("completed");
    expect(world.calls.llm).toEqual(calls);
  });

  it("stops and hands over when too little time is left for a step", async () => {
    const world = scriptedWorld(EVAL_WORLDS[0]);
    const id = await seedAnalysis(world.store, EVAL_WORLDS[0]);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    expect(await driveResearch({ ...world.deps }, id, EVAL_OWNER, 30_000)).toBe("continue");
    expect(world.calls.llm.research_strategy).toBeUndefined();
  });

  it("does not run a step another worker holds", async () => {
    const world = scriptedWorld(EVAL_WORLDS[0]);
    const id = await seedAnalysis(world.store, EVAL_WORLDS[0]);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    await world.store.claimResearch(id, "opportunities", 75, 3);
    expect(await driveResearch({ ...world.deps }, id, EVAL_OWNER)).toBe("busy");
    expect(world.calls.llm.research_strategy).toBeUndefined();
    void advanceOpportunityResearch;
  });

  it("hands over to a fresh worker only while work remains", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 202 }));
    const base = { store: scriptedWorld().store, analysisId: "a", owner: "o", origin: "https://firstfold.example", hop: 0 };
    await driveAndChain(base, { drive: async () => "continue", fetch, log: () => {} });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://firstfold.example/api/research/worker");
    expect(verifyWorkerClaim(new Headers(init.headers).get("x-firstfold-worker")!)).toMatchObject({ analysisId: "a", owner: "o", hop: 1 });
    await driveAndChain(base, { drive: async () => "completed", fetch, log: () => {} });
    await driveAndChain({ ...base, hop: 40 }, { drive: async () => "continue", fetch, log: () => {} });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("survives a lost hand-over: the run stays queued for the next visit", async () => {
    const outcome = await driveAndChain({ store: scriptedWorld().store, analysisId: "a", owner: "o", origin: "https://firstfold.example", hop: 0 }, { drive: async () => "continue", fetch: async () => { throw new Error("network"); }, log: () => {} });
    expect(outcome).toBe("continue");
  });
});

describe("runs planned by an older strategy", () => {
  it("re-plans before searching, so a stuck legacy run gets buyer-model-aware sources", async () => {
    const world = scriptedWorld(EVAL_WORLDS[0]);
    const id = await seedAnalysis(world.store, EVAL_WORLDS[0]);
    await startOpportunityResearch(world.deps, id, EVAL_OWNER);
    await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
    const run = await world.store.getResearch(id, "opportunities");
    // Simulate state saved before buyer models existed: strategy done, no version, no plan.
    const token = await world.store.claimResearch(id, "opportunities", 75, 3);
    const { strategyVersion: _version, ...legacy } = run!.state as Record<string, unknown>;
    void _version;
    await world.store.saveResearch(id, "opportunities", token!, { status: "queued", step: "plan", state: { ...legacy, phase: "plan" }, result: null, resultVersion: null, error: null, resetAttempts: true });
    await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
    expect(world.calls.llm.research_strategy).toBe(2);
    expect((await world.store.getResearch(id, "opportunities"))?.state).toMatchObject({ phase: "competitors", strategyVersion: 2 });
  });
});
