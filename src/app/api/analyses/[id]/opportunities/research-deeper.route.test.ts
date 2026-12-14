import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Research continues in after(); tests drive it explicitly instead.
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: () => {} }));
const session = vi.hoisted(() => ({ owner: "" }));
vi.mock("@/lib/server/http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/http")>();
  return {
    ...actual,
    requireAccountOwner: async () => session.owner,
    currentOwnerHash: async () => session.owner,
  };
});

import { EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { EVAL_OWNER, scriptedWorld, seedAnalysis } from "@/lib/server/opportunities/eval/harness";
import { advanceOpportunityResearch, KIND } from "@/lib/server/opportunities/pipeline";
import { assignMemoryWorkspace, entitlement, setMemoryEntitlement } from "@/lib/server/product-store";
import { POST } from "@/app/api/analyses/[id]/opportunities/route";
import { PUT as putContext } from "@/app/api/analyses/[id]/context/route";

const [LINKWELL] = EVAL_WORLDS;
const store = globalThis as typeof globalThis & { __firstfoldStore?: unknown };

function post(id: string, body: unknown) {
  return POST(new Request(`http://localhost/api/analyses/${id}/opportunities`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
}

async function setup() {
  const world = scriptedWorld(LINKWELL);
  store.__firstfoldStore = world.store;
  const id = await seedAnalysis(world.store, LINKWELL);
  assignMemoryWorkspace(EVAL_OWNER, LINKWELL.domain, LINKWELL.domain, id);
  setMemoryEntitlement(EVAL_OWNER, { founderPass: true, refreshesRemaining: 10 });
  session.owner = EVAL_OWNER;
  return { world, id };
}

async function finish(world: Awaited<ReturnType<typeof setup>>["world"], id: string) {
  let run = await world.store.getResearch(id, KIND);
  for (let index = 0; index < 40 && run?.status !== "completed" && run?.status !== "failed"; index += 1) run = await advanceOpportunityResearch(world.deps, id, EVAL_OWNER);
  expect(run?.status).toBe("completed");
}

describe("Research deeper (opportunities route)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    delete store.__firstfoldStore;
  });

  it("uses the included run first, records the focus, and charges no credit", async () => {
    const { world, id } = await setup();
    const response = await post(id, { action: "start", focus: { objective: "UK agencies", areas: ["geography"] } });
    expect(response.status).toBe(200);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(10);
    expect((await world.store.getFounderContext(id))?.researchFocus).toMatchObject({ objective: "UK agencies", areas: ["geography"] });
  });

  it("charges exactly one credit for a re-run, keeps the previous result, and ignores a duplicate submission", async () => {
    const { world, id } = await setup();
    await post(id, { action: "start" });
    await finish(world, id);

    // Inside the 24-hour cooldown: refused, nothing charged, focus not saved.
    const early = await post(id, { action: "refresh", focus: { objective: "Pricing pages", areas: ["pricing"] } });
    expect(early.ok).toBe(false);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(10);
    expect((await world.store.getFounderContext(id))?.researchFocus).toBeUndefined();

    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    const response = await post(id, { action: "refresh", focus: { objective: "Pricing pages", areas: ["pricing"] } });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.research.status).toBe("queued");
    expect(payload.research.result?.opportunities.length).toBeGreaterThan(0);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(9);
    expect((await world.store.getFounderContext(id))?.researchFocus?.objective).toBe("Pricing pages");

    // A double click while the run is queued starts nothing and charges nothing.
    const again = await post(id, { action: "refresh", focus: { objective: "Something else", areas: [] } });
    expect(again.status).toBe(200);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(9);
    expect((await world.store.getFounderContext(id))?.researchFocus?.objective).toBe("Pricing pages");
  });

  it("never lets the founder-context editor set or clear the research focus", async () => {
    const { world, id } = await setup();
    await post(id, { action: "start", focus: { objective: "Dental clinics", areas: ["industries"] } });
    const response = await putContext(
      new Request(`http://localhost/api/analyses/${id}/context`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerType: "businesses", researchFocus: { objective: "injected", areas: [] } }) }),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(200);
    const saved = await world.store.getFounderContext(id);
    expect(saved?.customerType).toBe("businesses");
    expect(saved?.researchFocus?.objective).toBe("Dental clinics");
  });

  it("refuses another account's analysis without charging anyone", async () => {
    const { id } = await setup();
    session.owner = "f".repeat(64);
    setMemoryEntitlement(session.owner, { founderPass: true, refreshesRemaining: 10 });
    const response = await post(id, { action: "start", focus: { objective: "x", areas: [] } });
    expect(response.status).toBe(404);
    expect((await entitlement(session.owner)).refreshesRemaining).toBe(10);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(10);
  });

  it("rejects an oversized objective before claiming anything", async () => {
    const { id } = await setup();
    const response = await post(id, { action: "start", focus: { objective: "x".repeat(401), areas: [] } });
    expect(response.ok).toBe(false);
    expect((await entitlement(EVAL_OWNER)).refreshesRemaining).toBe(10);
  });
});
