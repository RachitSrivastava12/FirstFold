import {
  ApiError,
  FinishReason,
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from "@google/genai";
import { AppError } from "@/lib/server/app-error";
import type { GeminiConfig } from "@/lib/server/env";
import { AttemptError, type LlmProvider, type ProviderCall, type ProviderOutput } from "@/lib/server/llm/structured";

/**
 * Default provider: the Gemini API through the official @google/genai SDK
 * (v3.9, `models.generateContent`), so development runs on the free tier.
 *
 * - Structured output: `responseMimeType: "application/json"` plus
 *   `responseJsonSchema` (our Zod-derived schema). Zod still validates the
 *   result; the schema is guidance, not trust.
 * - The SDK's own retries (5 attempts, up to 60s back-off by default) are
 *   disabled so the shared core's bounded retries and request deadline apply.
 * - Free-tier 429s are classified: a per-minute limit is retried briefly; a
 *   daily quota stops the stage with a clear message; a zero quota means the
 *   model isn't available to this key. There is never a fallback to a paid
 *   provider.
 * - Temperature is left at the model default, as Google recommends for Gemini 3.
 */

export type GeminiClient = {
  models: { generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse> };
};

const THINKING: Record<GeminiConfig["thinkingLevel"], ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
};

const BLOCKED_FINISH: ReadonlySet<string> = new Set([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
]);

type GoogleErrorBody = {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<{
      "@type"?: string;
      retryDelay?: string;
      reason?: string;
      violations?: Array<{ quotaId?: string; quotaMetric?: string; quotaValue?: string }>;
    }>;
  };
};

/** The SDK puts the API's JSON error body inside the message; read it if it's there. */
export function parseGoogleError(message: string): GoogleErrorBody["error"] | null {
  const start = message.indexOf("{");
  if (start === -1) return null;
  try {
    return (JSON.parse(message.slice(start)) as GoogleErrorBody).error ?? null;
  } catch {
    return null;
  }
}

function retryDelayMs(body: GoogleErrorBody["error"] | null, message: string): number {
  const fromDetails = body?.details?.find((detail) => detail.retryDelay)?.retryDelay;
  const raw = fromDetails ?? message.match(/retry in ([\d.]+)s/i)?.[1];
  const seconds = Number.parseFloat(raw ?? "");
  return Number.isFinite(seconds) ? Math.ceil(seconds * 1000) : 0;
}

/** Maps a Gemini API failure to an AppError, and says whether to retry and how long to wait. */
export function classifyGeminiError(status: number, message: string): AttemptError {
  const body = parseGoogleError(message);
  const text = `${body?.status ?? ""} ${body?.message ?? message}`;
  const violations = body?.details?.flatMap((detail) => detail.violations ?? []) ?? [];

  if (status === 429) {
    // A quota of zero means this model isn't offered to this key's tier at all.
    if (/limit:\s*0\b/.test(text) || violations.some((violation) => violation.quotaValue === "0")) {
      return new AttemptError(
        new AppError("config_missing", "Gemini model has no quota on this API key's tier; choose another GEMINI_MODEL"),
        false,
      );
    }
    const daily =
      violations.some((violation) => /per\s*day|PerDay/i.test(`${violation.quotaId} ${violation.quotaMetric}`)) ||
      /per\s*day|daily/i.test(text);
    if (daily) return new AttemptError(new AppError("provider_quota", `Gemini daily quota exhausted: ${text.trim()}`), false);

    const wait = retryDelayMs(body, message);
    return new AttemptError(new AppError("provider_busy", `Gemini rate limit: ${text.trim()}`), true, wait || 2_000);
  }

  if (status === 401 || status === 403 || (status === 400 && /api[_\s]?key/i.test(text))) {
    return new AttemptError(new AppError("config_missing", `Gemini rejected the request: ${text.trim()}`), false);
  }
  if (status === 404) {
    return new AttemptError(new AppError("config_missing", `Gemini model not found; check GEMINI_MODEL: ${text.trim()}`), false);
  }
  if (status === 408 || status >= 500) {
    return new AttemptError(new AppError("llm_failed", `Gemini ${status}: ${text.trim()}`), true);
  }
  // 400 and other client errors: our request is wrong; retrying won't help.
  return new AttemptError(new AppError("llm_failed", `Gemini ${status}: ${text.trim()}`), false);
}

export function createGeminiProvider(config: GeminiConfig, deps: { client?: GeminiClient } = {}): LlmProvider {
  const client: GeminiClient =
    deps.client ?? new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { retryOptions: { attempts: 1 } } });

  return {
    id: "gemini",
    model: config.model,
    async call({ jsonSchema, request, signal, timeoutMs }: ProviderCall): Promise<ProviderOutput> {
      const system = request.messages.filter((message) => message.role === "system").map((message) => message.content);
      const user = request.messages.filter((message) => message.role === "user").map((message) => ({ text: message.content }));

      let response: GenerateContentResponse;
      try {
        response = await client.models.generateContent({
          model: config.model,
          contents: [{ role: "user", parts: user }],
          config: {
            systemInstruction: system.length > 0 ? system.join("\n\n") : undefined,
            responseMimeType: "application/json",
            responseJsonSchema: jsonSchema,
            maxOutputTokens: request.maxOutputTokens,
            thinkingConfig: { thinkingLevel: THINKING[config.thinkingLevel] },
            abortSignal: signal,
            httpOptions: { timeout: timeoutMs },
          },
        });
      } catch (error) {
        if (error instanceof ApiError) throw classifyGeminiError(error.status, error.message);
        throw error;
      }

      const blockReason = response.promptFeedback?.blockReason;
      const candidate = response.candidates?.[0];
      const finish = candidate?.finishReason;
      const content =
        candidate?.content?.parts
          ?.filter((part) => typeof part.text === "string" && !part.thought)
          .map((part) => part.text)
          .join("") ?? null;
      const usage = response.usageMetadata;

      return {
        content,
        truncated: finish === FinishReason.MAX_TOKENS,
        refusal: blockReason ? `prompt blocked (${blockReason})` : finish && BLOCKED_FINISH.has(finish) ? `output blocked (${finish})` : null,
        model: response.modelVersion ?? config.model,
        usage: usage
          ? {
              promptTokens: usage.promptTokenCount ?? 0,
              // Thinking tokens are billed (and count against quota) as output.
              completionTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
              totalTokens: usage.totalTokenCount ?? 0,
              // Not reported by the API; free tier has no charge, paid tier is priced per token.
              costUsd: null,
            }
          : null,
      };
    },
  };
}
