import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  assignMemoryWorkspace,
  claimResearch,
  countActiveTracked,
  entitlement,
  listWorkspaces,
  refundResearch,
  resetMemoryProductStore,
  saveTracked,
  setMemoryEntitlement,
} from "@/lib/server/product-store";

// In-memory twins of the SQL functions. The SQL functions are the source of
// truth and have their own suite against Postgres (scripts/test-migrations.sh),
// including concurrency; these keep local development honest.

const owner = () => randomUUID().replaceAll("-", "").repeat(2);

beforeEach(() => resetMemoryProductStore());

describe("workspaces", () => {
  it("Explorer gets one workspace; same registrable domain reuses it", async () => {
    const o = owner();
    assignMemoryWorkspace(o, "foo.com", "foo.com", "a1");
    assignMemoryWorkspace(o, "foo.com", "app.foo.com", "a2");
    expect(await listWorkspaces(o)).toHaveLength(1);
    expect(() => assignMemoryWorkspace(o, "bar.com", "bar.com", "a3")).toThrow(expect.objectContaining({ code: "workspace_limit" }));
  });

  it("Founder Pass allows five; a sixth is refused", async () => {
    const o = owner();
    setMemoryEntitlement(o, { founderPass: true, refreshesRemaining: 10 });
    for (let index = 0; index < 5; index += 1) assignMemoryWorkspace(o, `d${index}.com`, `d${index}.com`, `a${index}`);
    expect(() => assignMemoryWorkspace(o, "d5.com", "d5.com", "a5")).toThrow(expect.objectContaining({ code: "workspace_limit" }));
    expect((await listWorkspaces(o)).every((item) => item.active)).toBe(true);
  });
});

describe("research allowance", () => {
  it("Explorer: one included run, resumes without charging, refunds a failed run", async () => {
    const o = owner();
    assignMemoryWorkspace(o, "foo.com", "foo.com", "a1");
    expect(await claimResearch("a1", o, false)).toBe("included");
    expect(await claimResearch("a1", o, false)).toBe("existing");
    expect(await claimResearch("a1", o, true)).toBe("exhausted");
    expect((await entitlement(o)).freeResearchUsed).toBe(true);
    await refundResearch("a1", o);
    expect((await entitlement(o)).freeResearchUsed).toBe(false);
    expect(await claimResearch("a1", o, false)).toBe("included");
  });

  it("Founder Pass: included run per workspace, pooled refreshes, 24-hour cooldown", async () => {
    const o = owner();
    setMemoryEntitlement(o, { founderPass: true, refreshesRemaining: 10 });
    assignMemoryWorkspace(o, "one.com", "one.com", "a1");
    assignMemoryWorkspace(o, "two.com", "two.com", "a2");
    expect(await claimResearch("a1", o, false)).toBe("included");
    expect(await claimResearch("a2", o, false)).toBe("included");
    expect((await entitlement(o)).refreshesRemaining).toBe(10);
    // The included run just happened, so a refresh waits out the cooldown.
    expect(await claimResearch("a1", o, true)).toBe("cooldown");
    expect((await entitlement(o)).refreshesRemaining).toBe(10);
  });

  it("refuses another owner's analysis", async () => {
    const o = owner();
    assignMemoryWorkspace(o, "foo.com", "foo.com", "a1");
    expect(await claimResearch("a1", owner(), false)).toBe("denied");
  });
});

describe("Explorer tracker cap", () => {
  it("counts active saves only, so dismissing never uses a slot", async () => {
    const o = owner();
    for (const id of ["opp-00001", "opp-00002", "opp-00003"]) await saveTracked("a1", o, { opportunityId: id, status: "saved", notes: "", draft: "" });
    await expect(saveTracked("a1", o, { opportunityId: "opp-00004", status: "saved", notes: "", draft: "" })).rejects.toMatchObject({ code: "upgrade_required" });
    await saveTracked("a1", o, { opportunityId: "opp-00005", status: "dismissed", notes: "", draft: "" });
    await saveTracked("a1", o, { opportunityId: "opp-00001", status: "dismissed", notes: "", draft: "" });
    expect(await countActiveTracked(o)).toBe(2);
    await saveTracked("a1", o, { opportunityId: "opp-00004", status: "saved", notes: "", draft: "" });
    await expect(saveTracked("a1", o, { opportunityId: "opp-00001", status: "saved", notes: "", draft: "" })).rejects.toMatchObject({ code: "upgrade_required" });
  });

  it("Founder Pass saves are not capped at three", async () => {
    const o = owner();
    setMemoryEntitlement(o, { founderPass: true, refreshesRemaining: 10 });
    for (let index = 0; index < 8; index += 1) await saveTracked("a1", o, { opportunityId: `opp-${String(index).padStart(5, "0")}`, status: "saved", notes: "", draft: "" });
    expect(await countActiveTracked(o)).toBe(8);
  });
});
