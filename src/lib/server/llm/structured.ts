import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import type { LlmUsage } from "@/lib/intelligence/schema";

/**
 * Provider-independent structured generation.
 *
 * This file owns everything that must behave identically whichever model
 * provider is used: JSON Schema conversion, JSON parsing, Zod validation,
 * bounded retries, per-attempt timeouts, the request deadline and usage
 * accounting. A provider adapter only performs one HTTP call and classifies
 * its failures.
 *
 * There is no fallback content and no fallback provider: if the configured
 * provider can't produce output that passes the schema within the retry
 * budget, the call throws.
 */

export type ChatMessage = { role: "system" | "user"; content: string };

export type StructuredRequest<T> = {
  /** Zod schema for the response; also converted to the JSON Schema sent to the model. */
  schema: z.ZodType<T>;
  /** Short identifier for the schema, e.g. "product_profile". */
  name: string;
  messages: ChatMessage[];
  /** Hard cap on completion tokens (includes reasoning tokens): the main per-call cost control. */
  maxOutputTokens: number;
  /** Used by providers that recommend setting it; Gemini 3 models keep their default. */
  temperature?: number;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  /** Total attempts including the first. Bounded to 3. */
  maxAttempts?: number;
  /** Absolute time after which no new attempt is started. */
  deadline?: number;
  signal?: AbortSignal;
};

export type StructuredResult<T> = { data: T; usage: LlmUsage };

export type ProviderId = "gemini" | "openrouter";

/** What one provider call returns when the HTTP request itself succeeded. */
export type ProviderOutput = {
  content: string | null;
  /** The model stopped because it ran out of output tokens. */
  truncated: boolean;
  /** Set when the provider refused or blocked the output (safety, policy). */
  refusal: string | null;
  model: string | null;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; costUsd: number | null } | null;
};

export type ProviderCall = {
  /** JSON Schema derived from the Zod schema. */
  jsonSchema: Record<string, unknown>;
  request: StructuredRequest<unknown>;
  signal: AbortSignal;
  timeoutMs: number;
};

export interface LlmProvider {
  readonly id: ProviderId;
  readonly model: string;
  /** Performs exactly one request. Throws AttemptError for classified failures. */
  call(input: ProviderCall): Promise<ProviderOutput>;
}

/** A failed attempt and whether another attempt could help. */
export class AttemptError extends Error {
  constructor(
    readonly appError: AppError,
    readonly retry: boolean,
    readonly waitMs = 0,
  ) {
    super(appError.message);
    this.name = "AttemptError";
  }
}

/** JSON Schema for the model: Zod output mode gives `additionalProperties: false` and all-required fields. */
export function toResponseSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: "draft-7", io: "output" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** Strips a Markdown code fence some providers wrap around JSON. */
export function extractJson(content: string): unknown {
  const trimmed = content.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

/** Longest we'll wait between attempts; longer waits fail the stage so the founder can retry later. */
export const MAX_RETRY_WAIT_MS = 8_000;

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

export async function runStructured<T>(
  provider: LlmProvider,
  request: StructuredRequest<T>,
  options: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<StructuredResult<T>> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = Math.min(Math.max(request.maxAttempts ?? 2, 1), 3);
  const timeoutMs = request.timeoutMs ?? 45_000;
  const jsonSchema = toResponseSchema(request.schema);

  const usage: LlmUsage = {
    provider: provider.id,
    model: provider.model,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    costUsd: null,
    attempts: 0,
  };
  let lastError: AppError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (request.deadline !== undefined && Date.now() + 5_000 > request.deadline) break;
    if (request.signal?.aborted) break;
    usage.attempts = attempt;

    const remaining = request.deadline === undefined ? timeoutMs : Math.min(timeoutMs, request.deadline - Date.now());
    const attemptTimeout = Math.max(remaining, 1_000);
    const signals = [AbortSignal.timeout(attemptTimeout)];
    if (request.signal) signals.push(request.signal);

    try {
      const output = await provider.call({
        jsonSchema,
        request: request as StructuredRequest<unknown>,
        signal: AbortSignal.any(signals),
        timeoutMs: attemptTimeout,
      });
      if (output.usage) {
        usage.promptTokens += output.usage.promptTokens;
        usage.completionTokens += output.usage.completionTokens;
        usage.totalTokens += output.usage.totalTokens;
        if (output.usage.costUsd !== null) usage.costUsd = (usage.costUsd ?? 0) + output.usage.costUsd;
      }
      if (output.model) usage.model = output.model;
      return { data: validate(output, request.schema), usage };
    } catch (error) {
      const failure =
        error instanceof AttemptError
          ? error
          : isAbort(error)
            ? new AttemptError(new AppError("llm_failed", `${provider.id} request timed out after ${attemptTimeout}ms`), true)
            : new AttemptError(new AppError("llm_failed", `${provider.id} request failed: ${String(error)}`, { cause: error }), true);
      lastError = failure.appError;
      if (!failure.retry || attempt === maxAttempts) break;

      const wait = failure.waitMs || 400 * attempt;
      // Don't sit out a long provider back-off inside a request: fail now, the founder can retry.
      if (wait > MAX_RETRY_WAIT_MS) break;
      if (request.deadline !== undefined && Date.now() + wait + 5_000 > request.deadline) break;
      await sleep(wait);
    }
  }

  throw lastError ?? new AppError("llm_failed", "No attempt could be made before the deadline");
}

function validate<T>(output: ProviderOutput, schema: z.ZodType<T>): T {
  if (output.refusal) {
    throw new AttemptError(new AppError("llm_failed", `Model refused: ${output.refusal}`), false);
  }
  if (output.truncated) {
    throw new AttemptError(new AppError("invalid_output", "Model ran out of output tokens"), true);
  }
  if (typeof output.content !== "string" || output.content.trim() === "") {
    throw new AttemptError(new AppError("invalid_output", "Model returned empty content"), true);
  }

  let parsed: unknown;
  try {
    parsed = extractJson(output.content);
  } catch {
    throw new AttemptError(new AppError("invalid_output", "Model returned malformed JSON"), true);
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AttemptError(
      new AppError("invalid_output", `Schema validation failed at ${issue?.path.join(".") || "root"}: ${issue?.message}`),
      true,
    );
  }
  return result.data;
}
