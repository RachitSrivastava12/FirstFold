import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The Supabase path of research-home resolution: one owner-scoped index query
 * (ids, workspaces and run kinds only) instead of several sequential reads of
 * full research rows. Workspace pages run this on every navigation.
 */

type Row = { id: string; workspace_id: string | null; owner_hash: string; research_runs: Array<{ kind: string }> };
const queries: Array<{ table: string; select: string; filters: Record<string, unknown> }> = [];
const rpcs: string[] = [];
let rows: Row[] = [];

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from(table: string) {
      const query = { table, select: "", filters: {} as Record<string, unknown> };
      queries.push(query);
      const chain = {
        select(columns: string) { query.select = columns; return chain; },
        eq(column: string, value: unknown) { query.filters[column] = value; return chain; },
        order() { return chain; },
        limit() {
          const owner = query.filters.owner_hash;
          return Promise.resolve({ data: rows.filter((row) => row.owner_hash === owner), error: null });
        },
      };
      return chain;
    },
    rpc(name: string, args: { p_owner: string }) {
      rpcs.push(name);
      const ids = [...new Set(rows.filter((row) => row.owner_hash === args.p_owner && row.workspace_id).map((row) => row.workspace_id))];
      return Promise.resolve({ data: ids.map((id) => ({ workspace_id: id, domain: "sendurl.to", created_at: "", active: true, live: true })), error: null });
    },
  }),
}));

const ME = "a".repeat(64);
const THEM = "b".repeat(64);
const store = { getResearch: vi.fn(async () => { throw new Error("must not read research rows to resolve"); }) };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  queries.length = 0;
  rpcs.length = 0;
  // Newest first, as the query orders them.
  rows = [
    { id: "today", workspace_id: "ws-sendurl", owner_hash: ME, research_runs: [] },
    { id: "other-domain", workspace_id: "ws-resend", owner_hash: ME, research_runs: [{ kind: "opportunities" }] },
    { id: "theirs", workspace_id: "ws-their-sendurl", owner_hash: THEM, research_runs: [{ kind: "opportunities" }] },
    { id: "dec13", workspace_id: "ws-sendurl", owner_hash: ME, research_runs: [{ kind: "prospects" }, { kind: "opportunities" }] },
    { id: "dec12", workspace_id: "ws-sendurl", owner_hash: ME, research_runs: [] },
  ];
});

afterEach(() => vi.unstubAllEnvs());

async function load() {
  // The shared test setup imported product-store before this file's mock; load fresh copies that use it.
  vi.resetModules();
  const { researchAnalysisId } = await import("@/lib/server/research-home");
  const product = await import("@/lib/server/product-store");
  return { researchAnalysisId, ...product };
}

describe("research home with Supabase", () => {
  it("finds the workspace's researched analysis with one owner-scoped query and no research payloads", async () => {
    const { researchAnalysisId } = await load();
    expect(await researchAnalysisId(store as never, "today", ME)).toBe("dec13");
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ table: "analyses", filters: { owner_hash: ME } });
    expect(queries[0].select).not.toMatch(/state|result/);
    expect(store.getResearch).not.toHaveBeenCalled();
  });

  it("keeps an analysis's own research", async () => {
    const { researchAnalysisId } = await load();
    expect(await researchAnalysisId(store as never, "dec13", ME)).toBe("dec13");
  });

  it("ignores legacy prospect runs and other workspaces of the same account", async () => {
    rows = rows.map((row) => (row.id === "dec13" ? { ...row, research_runs: [{ kind: "prospects" }] } : row));
    const { researchAnalysisId } = await load();
    expect(await researchAnalysisId(store as never, "today", ME)).toBe("today");
  });

  it("never resolves into another account's workspace", async () => {
    const { researchAnalysisId, workspaceAnalysisIds } = await load();
    expect(await researchAnalysisId(store as never, "theirs", ME)).toBe("theirs");
    expect(await workspaceAnalysisIds("theirs", ME)).toEqual([]);
    expect(await workspaceAnalysisIds("today", ME)).toEqual(["today", "dec13", "dec12"]);
  });

  it("reads the workspace plan state without a separate analysis lookup", async () => {
    const { workspaceForAnalysis } = await load();
    const workspace = await workspaceForAnalysis("today", ME);
    expect(workspace?.id).toBe("ws-sendurl");
    expect(queries.filter((query) => query.table === "analyses")).toHaveLength(1);
    expect(rpcs).toEqual(["owner_workspaces"]);
  });
});
