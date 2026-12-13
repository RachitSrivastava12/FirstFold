import { describe, expect, it, vi } from "vitest";
import { scrapePage } from "@/lib/server/extraction/firecrawl";

describe("Firecrawl request deadlines", () => {
  it("settles a request that ignores its abort signal (the 207 s hang)", async () => {
    vi.useFakeTimers();
    try {
      // A transport that never resolves and never honours the abort.
      const hung = (() => new Promise<Response>(() => undefined)) as unknown as typeof fetch;
      const pending = scrapePage({ url: "https://sendurl.to/", fullPage: true, screenshot: false, timeoutMs: 30_000 }, { fetch: hung, apiKey: "test-key" });
      const outcome = pending.then(() => "resolved", (error) => error);
      await vi.advanceTimersByTimeAsync(30_000 + 8_000 + 2_000 + 1);
      expect(await outcome).toMatchObject({ code: "unreachable" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts the transport when the hard deadline fires", async () => {
    vi.useFakeTimers();
    try {
      let aborted = false;
      const watching = ((_: string, init?: RequestInit) => new Promise<Response>(() => {
        init?.signal?.addEventListener("abort", () => { aborted = true; });
      })) as unknown as typeof fetch;
      const outcome = scrapePage({ url: "https://example.com/", fullPage: false, screenshot: false, timeoutMs: 5_000 }, { fetch: watching, apiKey: "test-key" }).catch((error) => error);
      await vi.advanceTimersByTimeAsync(5_000 + 8_000 + 2_000 + 1);
      await outcome;
      expect(aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
