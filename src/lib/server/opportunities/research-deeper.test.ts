import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/server/app-error";
import { EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { EVAL_OWNER, runOfflineEvaluation, seedAnalysis, scriptedWorld } from "@/lib/server/opportunities/eval/harness";
import { briefForPrompt, buildProductBrief } from "@/lib/server/opportunities/brief";
import { mergeWithPrevious } from "@/lib/server/opportunities/merge";
import { advanceOpportunityResearch, KIND, runOpportunityResearchToCompletion, toOpportunityView } from "@/lib/server/opportunities/pipeline";
import { founderContextSchema, type OpportunityResearch } from "@/lib/intelligence/opportunities";

const [LINKWELL] = EVAL_WORLDS;

async function completedRun() {
  const { world, analysisId, result } = await runOfflineEvaluation(LINKWELL);
  return { world, analysisId, first: result };
}

/** A finding the next run will not find again (a different source). */
function extraFinding(result: OpportunityResearch): OpportunityResearch["opportunities"][number] {
  const base = result.opportunities[0];
  return { ...base, id: "previous-only-0001", subject: { ...base.subject, name: "Earlier Prospect Ltd", url: "https://earlier-prospect.example/" } };
}

describe("Research deeper: merging a previous run", () => {
  it("keeps previous findings the new run did not find, after the new ones, without duplicates", async () => {
    const { first } = await completedRun();
    const previous = { ...first, opportunities: [...first.opportunities, extraFinding(first)] };
    const merged = mergeWithPrevious(first, previous);
    const ids = merged.opportunities.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...first.opportunities.map((item) => item.id), "previous-only-0001"]);
    expect(merged.limitations.at(-1)).toMatch(/1 finding comes from your previous research run/);
  });

  it("lets the new run's version of a finding win and adds no note when nothing is carried", async () => {
    const { first } = await completedRun();
    const stale = { ...first, opportunities: first.opportunities.map((item) => ({ ...item, summary: "old wording" })) };
    const merged = mergeWithPrevious(first, stale);
    expect(merged.opportunities).toEqual(first.opportunities);
    expect(merged.limitations).toEqual(first.limitations);
  });

  it("dedupes competitors by domain and stays within the schema's limits", async () => {
    const { first } = await completedRun();
    const many = Array.from({ length: 80 }, (_, index) => ({ ...extraFinding(first), id: `previous-${String(index).padStart(4, "0")}`, subject: { ...first.opportunities[0].subject, url: `https://p${index}.example/` } }));
    const merged = mergeWithPrevious(first, { ...first, opportunities: many, competitors: [...first.competitors, ...first.competitors] });
    expect(merged.opportunities.length).toBeLessThanOrEqual(60);
    expect(merged.competitors.length).toBe(first.competitors.length);
  });
});

describe("Research deeper: a re-run keeps what was verified", () => {
  it("shows the previous result while the new run works, then merges it into the new result", async () => {
    const { world, analysisId, first } = await completedRun();
    // Make the previous result hold a finding this run will not repeat.
    // getResearch returns a copy; write the stored run directly.
    const entry = (world.store as unknown as { entry(id: string): { research: Map<string, { result: unknown }> } }).entry(analysisId);
    entry.research.get(KIND)!.result = { ...first, opportunities: [...first.opportunities, extraFinding(first)] };
    expect(await world.store.restartResearch(analysisId, KIND)).toBe(true);

    const queued = toOpportunityView((await world.store.getResearch(analysisId, KIND))!);
    expect(queued.status).toBe("queued");
    expect(queued.result?.opportunities.map((item) => item.id)).toContain("previous-only-0001");

    let run = await world.store.getResearch(analysisId, KIND);
    for (let index = 0; index < 40 && run?.status !== "completed" && run?.status !== "failed"; index += 1) {
      run = await advanceOpportunityResearch(world.deps, analysisId, EVAL_OWNER);
    }
    const view = toOpportunityView(run!);
    expect(view.status).toBe("completed");
    const ids = view.result!.opportunities.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of first.opportunities) expect(ids).toContain(item.id);
    expect(ids).toContain("previous-only-0001");
    // The stored state is trimmed as before: the previous result lives on only inside the merged result.
    expect(Object.keys(run!.state as object).sort()).toEqual(["startedAtMs", "usage"]);
  });

  it("keeps showing the previous findings when the re-run fails, and through a retry", async () => {
    const { world, analysisId, first } = await completedRun();
    type Llm = NonNullable<typeof world.deps.llm>;
    world.deps.llm = (async (request: Parameters<Llm>[0]) => {
      throw new AppError("invalid_output", `scripted failure: ${request.name}`);
    }) as Llm;
    await world.store.restartResearch(analysisId, KIND);
    let run = await world.store.getResearch(analysisId, KIND);
    for (let index = 0; index < 10 && run?.status !== "failed"; index += 1) run = await advanceOpportunityResearch(world.deps, analysisId, EVAL_OWNER);
    const failed = toOpportunityView(run!);
    expect(failed.status).toBe("failed");
    expect(failed.result?.opportunities.length).toBe(first.opportunities.length);

    // "Try again" restarts a failed run: the findings it started from stay.
    expect(await world.store.startResearch(analysisId, KIND)).toBe(true);
    const retried = toOpportunityView((await world.store.getResearch(analysisId, KIND))!);
    expect(retried.result?.opportunities.length).toBe(first.opportunities.length);
  });

  it("a first run has no previous result", async () => {
    const world = scriptedWorld(LINKWELL);
    const id = await seedAnalysis(world.store, LINKWELL);
    const run = await runOpportunityResearchToCompletion(world.deps, id, EVAL_OWNER, { maxSteps: 1 });
    expect(toOpportunityView(run!).result).toBeNull();
  });
});

describe("Research deeper: the founder's objective reaches planning", () => {
  it("adds the objective and focus areas to the fenced product brief", () => {
    const founder = founderContextSchema.parse({ researchFocus: { objective: "Digital agencies in the UK", areas: ["geography", "industries"] } });
    const brief = buildProductBrief({ domain: LINKWELL.domain, profile: LINKWELL.profile, customers: null, founder });
    expect(brief.founderContextUsed).toBe(true);
    const text = briefForPrompt(brief);
    expect(text).toContain("Founder's research objective for this run: Digital agencies in the UK");
    expect(text).toContain("Founder asked this run to focus on: Geographic markets, Industries");
  });

  it("leaves the brief unchanged without one", () => {
    const brief = buildProductBrief({ domain: LINKWELL.domain, profile: LINKWELL.profile, customers: null, founder: null });
    expect(briefForPrompt(brief)).not.toMatch(/research objective|focus on/);
  });

  it("bounds the objective", () => {
    expect(founderContextSchema.safeParse({ researchFocus: { objective: "x".repeat(401), areas: [] } }).success).toBe(false);
    expect(founderContextSchema.safeParse({ researchFocus: { areas: ["everything"] } }).success).toBe(false);
  });
});
