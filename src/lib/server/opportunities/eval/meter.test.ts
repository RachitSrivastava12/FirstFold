import { describe, expect, it } from "vitest";
import { installMeter } from "@/lib/server/opportunities/eval/meter";

const caps = { firecrawlSearches: 1, analysisReads: 1, researchReads: 1, firecrawlCredits: 4, modelRequests: 2, hnRequests: 1, githubRequests: 1 };

function harness(status = 200) {
  const sent: string[] = [];
  const target = { fetch: (async (input: string | URL | Request) => { sent.push(String(input)); return new Response("{}", { status }); }) as typeof fetch };
  return { target, sent, meter: installMeter(caps, target) };
}

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

describe("benchmark meter", () => {
  it("counts failed requests and refuses anything past a cap before it is sent", async () => {
    const { target, sent, meter } = harness(500);
    await target.fetch("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent?key=SECRET");
    await target.fetch("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent?key=SECRET");
    await expect(target.fetch("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent")).rejects.toThrow(/model request cap/);
    expect(sent).toHaveLength(2);
    expect(meter.totals()).toMatchObject({ modelRequests: 2, failures: 2 });
    expect(JSON.stringify(meter.ledger)).not.toContain("SECRET");
  });

  it("enforces per-phase read caps, the credit cap and unknown hosts", async () => {
    const { target, sent, meter } = harness();
    await target.fetch("https://api.firecrawl.dev/v2/map", post({ url: "https://a.example" }));
    await expect(target.fetch("https://api.firecrawl.dev/v2/scrape", post({ url: "https://a.example" }))).rejects.toThrow(/analysis read cap/);
    meter.setPhase("research");
    await expect(target.fetch("https://api.firecrawl.dev/v2/map", post({}))).rejects.toThrow(/map is not part of research/);
    await target.fetch("https://api.firecrawl.dev/v2/search", post({ query: "q", limit: 8 }));
    // 1 (map) + 2 (search) = 3 credits; one more scrape fits, then the cap is hit.
    await target.fetch("https://api.firecrawl.dev/v2/scrape", post({ url: "https://b.example" }));
    await expect(target.fetch("https://api.firecrawl.dev/v2/search", post({ query: "q2", limit: 8 }))).rejects.toThrow(/credit cap|web search cap/);
    await expect(target.fetch("https://evil.example/")).rejects.toThrow(/unexpected host/);
    expect(meter.totals().firecrawlCredits).toBe(4);
    expect(sent).toHaveLength(3);
    meter.restore();
  });

  it("refuses Exa unless approved, and counts it when it is", async () => {
    const { target, sent, meter } = harness();
    await expect(target.fetch("https://api.exa.ai/search", post({ query: "q" }))).rejects.toThrow(/Exa cap/);
    expect(sent).toHaveLength(0);
    meter.restore();
    const approved = { fetch: (async () => new Response("{}")) as typeof fetch };
    const allowed = installMeter({ ...caps, exaRequests: 1 }, approved);
    await approved.fetch("https://api.exa.ai/search", post({ query: "q" }));
    await expect(approved.fetch("https://api.exa.ai/search", post({ query: "q2" }))).rejects.toThrow(/Exa cap/);
    await expect(approved.fetch("https://api.exa.ai/contents", post({ ids: [] }))).rejects.toThrow(/unexpected host/);
    expect(allowed.totals().exaRequests).toBe(1);
    allowed.restore();
  });

  it("refuses Exa requests outside the priced search tier, and records what Exa reports charging", async () => {
    const target = { fetch: (async () => Response.json({ results: [], costDollars: { total: 0.005 } })) as typeof fetch };
    const meter = installMeter({ ...caps, exaRequests: 3 }, target);
    await expect(target.fetch("https://api.exa.ai/search", post({ query: "q", numResults: 25 }))).rejects.toThrow(/priced search tier/);
    await expect(target.fetch("https://api.exa.ai/search", post({ query: "q", contents: { text: true } }))).rejects.toThrow(/priced search tier/);
    await expect(target.fetch("https://api.exa.ai/search", post({ query: "q", type: "deep" }))).rejects.toThrow(/priced search tier/);
    await target.fetch("https://api.exa.ai/search", post({ query: "q", type: "auto", numResults: 8 }));
    expect(meter.totals().exaRequests).toBe(1);
    expect(meter.totals().exaReportedUsd).toBeCloseTo(0.005);
    meter.restore();
  });

  it("refuses a request whose worst case would break the money ceiling, before sending it", async () => {
    const sent: string[] = [];
    const target = { fetch: (async (input: string | URL | Request) => { sent.push(String(input)); return Response.json({ usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500 } }); }) as typeof fetch };
    const prices = { firecrawlCreditUsd: 0.01, exaSearchUsd: 0.007, modelInputPerMillionUsd: 0.25, modelOutputPerMillionUsd: 1.5, modelMaxOutputTokens: 65_536 };
    const meter = installMeter({ ...caps, modelRequests: 10, budgetUsd: 0.05, prices }, target);
    const model = (maxOutputTokens?: number) => target.fetch("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent", post({ contents: [], generationConfig: maxOutputTokens ? { maxOutputTokens } : {} }));
    // 8k output cap: worst case ~$0.012, fits; actual usage is then recorded from the response.
    await model(8_000);
    expect(meter.totals().estimatedUsd).toBeLessThan(0.002);
    // No cap stated: worst case is the model's full output limit (~$0.098), over the ceiling.
    await expect(model()).rejects.toThrow(/money ceiling/);
    expect(sent).toHaveLength(1);
    meter.restore();
  });
});
describe("concurrent budget reservations", () => {
  it("counts outstanding requests before allowing another paid request", async () => {
    const pending: Array<(response: Response) => void> = [];

    const target = {
      fetch: (() => new Promise<Response>((resolve) => {
        pending.push(resolve);
      })) as typeof fetch,
    };

    const meter = installMeter({
      ...caps,
      modelRequests: 10,
      budgetUsd: 0.05,
    }, target);

    const model = () => target.fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/m:generateContent",
      post({
        contents: [],
        generationConfig: { maxOutputTokens: 20_000 },
      }),
    );

    const first = model();

    await expect(model()).rejects.toThrow(/money ceiling/);
    expect(pending).toHaveLength(1);

    pending[0](Response.json({
      usageMetadata: {
        promptTokenCount: 1000,
        candidatesTokenCount: 500,
        thoughtsTokenCount: 100,
      },
    }));

    await first;

    const second = model();

    expect(pending).toHaveLength(2);
    await expect(model()).rejects.toThrow(/money ceiling/);

    pending[1](Response.json({
      usageMetadata: {
        promptTokenCount: 1000,
        candidatesTokenCount: 500,
      },
    }));

    await second;
    expect(meter.totals().estimatedUsd).toBeLessThan(0.05);

    meter.restore();
  });
});
