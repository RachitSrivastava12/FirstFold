import { describe, expect, it } from "vitest";
import { EVAL_WORLDS } from "@/lib/server/opportunities/eval/fixtures";
import { formatReport, runOfflineEvaluation } from "@/lib/server/opportunities/eval/harness";
import { holdoutWorld } from "@/lib/server/opportunities/eval/holdout";

/**
 * `npm run eval:research`: prints the offline (synthetic) evaluation report.
 * Development worlds: the rules were written against these.
 * Holdout world: frozen expectations the rules were not developed against.
 * It is reported, never asserted, so a miss can't be "fixed" by editing it.
 */
describe("opportunity research offline evaluation", () => {
  it("reports results on the labelled synthetic fixtures", async () => {
    const runs = [];
    for (const world of EVAL_WORLDS) runs.push(await runOfflineEvaluation(world));
    console.log(`\n${formatReport(runs)}\n`);
    expect(runs.every((run) => run.rows.length > 0)).toBe(true);
  });

  it("reports results on the frozen holdout", async () => {
    const { world, sha256, frozen } = holdoutWorld();
    // Refuse to report against edited expectations.
    expect(frozen, `holdout.expected.json changed (sha256 ${sha256}); the holdout is no longer independent`).toBe(true);
    const run = await runOfflineEvaluation(world);
    console.log(`\nHOLDOUT (expectations frozen, sha256 ${sha256.slice(0, 12)}…)\n${formatReport([run])}\n`);
    expect(run.rows.length).toBeGreaterThan(20);
  });
});
