import { AppError } from "@/lib/server/app-error";
import type { OpenRouterConfig } from "@/lib/server/env";
import { AttemptError, type LlmProvider, type ProviderCall, type ProviderOutput } from "@/lib/server/llm/structured";

/**
 * Optional provider: OpenRouter's Chat Completions API. Not used unless
 * LLM_PROVIDER=openrouter. FirstFold never switches to it automatically.
 *
 * Contract verified against openrouter.ai/docs (2026-12-12):
 * - `response_format: { type: "json_schema", json_schema: { name, strict, schema } }`
 * - `provider.require_parameters: true` so we're only routed to endpoints that
 *   honour the schema.
 * - `usage` (tokens and `cost`) is returned by default.
 * - Errors arrive as non-2xx `{ error: { code, message } }` or inside a 200
 *   body (`error` or `choices[0].error`), so both are checked.
 */

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

type ChatCompletion = {
  model?: string;
  error?: { code?: number | string; message?: string };
  choices?: Array<{
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
    error?: { code?: number | string; message?: string };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; cost?: number };
};

function classifyHttp(status: number, message: string, retryAfter: string | null): AttemptError {
  const waitMs = Math.min(Number.parseFloat(retryAfter ?? "") * 1000 || 1500, 5000);
  if (status === 401 || status === 403) {
    return new AttemptError(new AppError("config_missing", `OpenRouter rejected the API key: ${message}`), false);
  }
  if (status === 402) return new AttemptError(new AppError("budget_exceeded", `OpenRouter credits: ${message}`), false);
  if (status === 429) {
    return new AttemptError(new AppError("provider_busy", `OpenRouter rate limit: ${message}`), true, waitMs);
  }
  if (status === 408 || status >= 500) {
    return new AttemptError(new AppError("llm_failed", `OpenRouter ${status}: ${message}`), true, waitMs);
  }
  // 400, 404, 413, 422: our request is wrong; retrying won't help.
  return new AttemptError(new AppError("llm_failed", `OpenRouter ${status}: ${message}`), false);
}

export function createOpenRouterProvider(config: OpenRouterConfig, deps: { fetch?: typeof fetch } = {}): LlmProvider {
  const fetchImpl = deps.fetch ?? fetch;

  return {
    id: "openrouter",
    model: config.model,
    async call({ jsonSchema, request, signal }: ProviderCall): Promise<ProviderOutput> {
      const response = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": config.siteUrl,
          "X-OpenRouter-Title": "FirstFold",
        },
        body: JSON.stringify({
          model: config.model,
          messages: request.messages,
          response_format: { type: "json_schema", json_schema: { name: request.name, strict: true, schema: jsonSchema } },
          provider: { require_parameters: true },
          max_tokens: request.maxOutputTokens,
          temperature: request.temperature ?? 0.2,
          reasoning: { effort: config.reasoningEffort, exclude: true },
        }),
        signal,
        cache: "no-store",
      });

      let json: ChatCompletion | null = null;
      try {
        json = (await response.json()) as ChatCompletion;
      } catch {
        json = null;
      }

      if (!response.ok) {
        throw classifyHttp(response.status, json?.error?.message ?? `HTTP ${response.status}`, response.headers.get("retry-after"));
      }
      if (!json) throw new AttemptError(new AppError("llm_failed", "OpenRouter returned a non-JSON body"), true);

      const choice = json.choices?.[0];
      const embedded = json.error ?? choice?.error;
      if (embedded) {
        const code = Number(embedded.code);
        throw Number.isFinite(code) && code >= 400
          ? classifyHttp(code, embedded.message ?? "unknown", null)
          : new AttemptError(new AppError("llm_failed", `OpenRouter error: ${embedded.message ?? "unknown"}`), true);
      }

      const usage = json.usage;
      return {
        content: choice?.message?.content ?? null,
        truncated: choice?.finish_reason === "length",
        refusal: choice?.message?.refusal ?? null,
        model: json.model ?? null,
        usage: usage
          ? {
              promptTokens: usage.prompt_tokens ?? 0,
              completionTokens: usage.completion_tokens ?? 0,
              totalTokens: usage.total_tokens ?? (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0),
              costUsd: typeof usage.cost === "number" ? usage.cost : null,
            }
          : null,
      };
    },
  };
}
