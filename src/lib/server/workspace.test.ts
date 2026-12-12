import { beforeEach, describe, expect, it, vi } from "vitest";
import { IMPLEMENTED_STAGE_IDS } from "@/lib/analysis/stages";
import { hashSessionToken } from "@/lib/server/session";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { isMissingWebsiteColumn, parseIntelligence } from "@/lib/server/store/supabase";
import { readWorkspace } from "@/lib/server/workspace";
import { fixtureCustomers, fixtureProfile, fixtureWebsite } from "@/test/fixtures";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const OWNER = hashSessionToken("A".repeat(43));
const STRANGER = hashSessionToken("B".repeat(43));

let store: MemoryAnalysisStore;
let id: string;

async function completeAnalysis(intelligence: Parameters<MemoryAnalysisStore["seedIntelligence"]>[1]) {
  const created = await store.createOrReuse({
    ownerHash: OWNER,
    submittedUrl: "tidyshift.example",
    normalizedUrl: "https://tidyshift.example/",
    domain: "tidyshift.example",
    dedupeWindowSeconds: 600,
  });
  for (const [index, stage] of IMPLEMENTED_STAGE_IDS.entries()) {
    const attempt = await store.claimStage(created.id, stage, 90, 3);
    await store.finishStage(created.id, stage, attempt ?? 0, { error: null, nextStage: IMPLEMENTED_STAGE_IDS[index + 1] ?? null });
  }
  await store.seedIntelligence(created.id, intelligence);
  return created.id;
}

beforeEach(async () => {
  store = new MemoryAnalysisStore();
  id = await completeAnalysis({ profile: fixtureProfile, website: fixtureWebsite, customers: fixtureCustomers });
});

describe("reading the workspace", () => {
  it("restores a persisted analysis for its owner", async () => {
    const load = await readWorkspace(id, OWNER, { store });
    expect(load.kind).toBe("ok");
    if (load.kind !== "ok") return;
    expect(load.snapshot).toMatchObject({ status: "completed", website: fixtureWebsite, customers: fixtureCustomers });
  });

  it("treats someone else's analysis, a missing session and a malformed ID alike", async () => {
    expect(await readWorkspace(id, STRANGER, { store })).toEqual({ kind: "unavailable", code: "not_found" });
    expect(await readWorkspace(id, null, { store })).toEqual({ kind: "unavailable", code: "not_found" });
    expect(await readWorkspace("not-a-uuid", OWNER, { store })).toEqual({ kind: "unavailable", code: "not_found" });
  });

  it("never runs or claims a stage, however often pages are opened", async () => {
    const claim = vi.spyOn(store, "claimStage");
    const finish = vi.spyOn(store, "finishStage");
    const retry = vi.spyOn(store, "retryStage");
    const create = vi.spyOn(store, "createOrReuse");
    const before = await store.getForOwner(id, OWNER);
    for (let visit = 0; visit < 5; visit += 1) await readWorkspace(id, OWNER, { store });
    expect(claim).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
    expect(retry).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(await store.getForOwner(id, OWNER)).toEqual(before);
  });

  it("restores analyses made before the website review existed", async () => {
    const legacyId = await completeAnalysis({ profile: fixtureProfile, website: null, customers: fixtureCustomers });
    const load = await readWorkspace(legacyId, OWNER, { store });
    expect(load.kind === "ok" && load.snapshot.website).toBeNull();
    expect(load.kind === "ok" && load.snapshot.profile?.productName.value).toBe("Tidyshift");
  });
});

describe("stored intelligence compatibility", () => {
  it("parses a version 1 row with no website column", () => {
    const parsed = parseIntelligence({ profile: fixtureProfile, customer_insights: fixtureCustomers });
    expect(parsed.website).toBeNull();
    expect(parsed.profile?.productName.value).toBe("Tidyshift");
    expect(parsed.customers?.segments).toHaveLength(2);
  });

  it("hides documents that no longer validate instead of rendering them", () => {
    const parsed = parseIntelligence({ profile: { nope: true }, customer_insights: null, website_assessment: { health: [] } });
    expect(parsed).toEqual({ profile: null, website: null, customers: null });
  });

  it("recognises a database that hasn't had the website migration yet", () => {
    expect(isMissingWebsiteColumn({ code: "42703", message: "column product_profiles.website_assessment does not exist" })).toBe(true);
    expect(isMissingWebsiteColumn({ code: "PGRST204", message: "Could not find the 'website_assessment' column" })).toBe(true);
    expect(isMissingWebsiteColumn({ code: "42703", message: "column other does not exist" })).toBe(false);
    expect(isMissingWebsiteColumn(null)).toBe(false);
  });
});
