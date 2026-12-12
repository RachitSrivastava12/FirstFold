import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { generateStructured } from "@/lib/server/llm";
import { createOpenRouterProvider } from "@/lib/server/llm/openrouter";
import { extractJson, runStructured, toResponseSchema, type StructuredRequest } from "@/lib/server/llm/structured";

const schema = z.object({ name: z.string(), tags: z.array(z.string()) });

const config = { apiKey: "test-key", model: "google/gemini-3.8-flash", reasoningEffort: "low" as const, siteUrl: "http://localhost:3000" };

function completion(content: string, extra: Record<string, unknown> = {}) {
  return {
    model: "google/gemini-3.8-flash",
    choices: [{ finish_reason: "stop", message: { content } }],
    usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cost: 0.0002 },
    ...extra,
  };
}

function reply(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function setup(...responses: Array<Response | Error>) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    if (response instanceof Error) fetch.mockRejectedValueOnce(response);
    else fetch.mockResolvedValueOnce(response);
  }
  const sleep = vi.fn(async () => {});
  const request: StructuredRequest<z.infer<typeof schema>> = {
    schema,
    name: "test",
    messages: [{ role: "user", content: "hi" }],
    maxOutputTokens: 500,
    maxAttempts: 3,
  };
  return { fetch, sleep, run: () => runStructured(createOpenRouterProvider(config, { fetch }), request, { sleep }) };
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("expected failure");
}

describe("structured generation via OpenRouter (optional provider)", () => {
  it("sends a strict JSON schema request and returns validated data with usage", async () => {
    const { fetch, run } = setup(reply(completion('{"name":"Acme","tags":["a"]}')));
    const result = await run();

    expect(result.data).toEqual({ name: "Acme", tags: ["a"] });
    expect(result.usage).toMatchObject({ provider: "openrouter", promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: 0.0002, attempts: 1 });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("google/gemini-3.8-flash");
    expect(body.max_tokens).toBe(500);
    expect(body.provider).toEqual({ require_parameters: true });
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema).toMatchObject({ name: "test", strict: true });
    expect(body.response_format.json_schema.schema).toMatchObject({ additionalProperties: false, required: ["name", "tags"] });
  });

  it("retries output that fails the schema, then succeeds, summing usage", async () => {
    const { fetch, run } = setup(reply(completion('{"name":42}')), reply(completion('{"name":"Acme","tags":[]}')));
    const result = await run();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.usage.attempts).toBe(2);
    expect(result.usage.totalTokens).toBe(240);
  });

  it("never returns made-up data when every attempt is invalid", async () => {
    const { fetch, run } = setup(reply(completion("not json")), reply(completion("{}")), reply(completion('{"name":1}')));
    const error = await failure(run());
    expect(error.code).toBe("invalid_output");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries rate limits and honours Retry-After (capped)", async () => {
    const { sleep, run } = setup(
      reply({ error: { code: 429, message: "slow down" } }, 429, { "retry-after": "2" }),
      reply(completion('{"name":"Acme","tags":[]}')),
    );
    await expect(run()).resolves.toMatchObject({ data: { name: "Acme" } });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("detects errors delivered inside an HTTP 200 body", async () => {
    const { fetch, run } = setup(
      reply({ choices: [{ finish_reason: "error", error: { code: 502, message: "upstream died" }, message: { content: "" } }] }),
      reply(completion('{"name":"Acme","tags":[]}')),
    );
    await expect(run()).resolves.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry exhausted credits or a bad API key", async () => {
    const credits = setup(reply({ error: { code: 402, message: "Insufficient credits" } }, 402));
    expect((await failure(credits.run())).code).toBe("budget_exceeded");
    expect(credits.fetch).toHaveBeenCalledTimes(1);

    const auth = setup(reply({ error: { code: 401, message: "No auth" } }, 401));
    expect((await failure(auth.run())).code).toBe("config_missing");
    expect(auth.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry a malformed request (400)", async () => {
    const { fetch, run } = setup(reply({ error: { code: 400, message: "bad schema" } }, 400));
    expect((await failure(run())).code).toBe("llm_failed");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("treats truncated output as invalid and retries", async () => {
    const { fetch, run } = setup(
      reply({ choices: [{ finish_reason: "length", message: { content: '{"name":"Ac' } }] }),
      reply(completion('{"name":"Acme","tags":[]}')),
    );
    await expect(run()).resolves.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("maps network errors and timeouts to llm_failed after bounded retries", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const { fetch, run } = setup(timeout, new TypeError("fetch failed"), timeout);
    expect((await failure(run())).code).toBe("llm_failed");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not start an attempt past the deadline", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const error = await failure(
      runStructured(createOpenRouterProvider(config, { fetch }), {
        schema,
        name: "t",
        messages: [],
        maxOutputTokens: 10,
        deadline: Date.now() + 1000,
      }),
    );
    expect(error.code).toBe("llm_failed");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fails with config_missing when no API key is configured", async () => {
    vi.stubEnv("LLM_PROVIDER", "openrouter");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const error = await failure(generateStructured({ schema, name: "t", messages: [], maxOutputTokens: 10 }));
    expect(error.code).toBe("config_missing");
    vi.unstubAllEnvs();
  });
});

describe("helpers", () => {
  it("extracts JSON from code fences", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson(' {"a":1} ')).toEqual({ a: 1 });
  });

  it("produces a provider-friendly schema without $schema", () => {
    const json = toResponseSchema(schema);
    expect(json.$schema).toBeUndefined();
    expect(json.type).toBe("object");
  });
});
