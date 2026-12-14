import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AppError } from "@/lib/server/app-error";
import { getGeminiConfig, getLlmProvider } from "@/lib/server/env";
import { classifyGeminiError } from "@/lib/server/llm/gemini";

/**
 * The assistant's one model call: a streamed Gemini answer through the same
 * SDK, key and model the pipeline uses (GEMINI_MODEL, default
 * gemini-3.1-flash-lite), with minimal thinking and a hard output cap.
 * No tools, no search grounding: the assistant cannot reach the web.
 */

export const ASSISTANT_MAX_OUTPUT_TOKENS = 1_200;
export const ASSISTANT_TIMEOUT_MS = 45_000;

export type AssistantTurn = { role: "user" | "model"; text: string };
export type AssistantModelInput = { system: string; turns: AssistantTurn[]; signal: AbortSignal };
export type AssistantStream = (input: AssistantModelInput) => AsyncIterable<string>;

export function geminiAssistantStream(): AssistantStream {
  // Exactly one provider per deployment; the assistant streams through Gemini only.
  if (getLlmProvider() !== "gemini") throw new AppError("config_missing", "Ask FirstFold needs LLM_PROVIDER=gemini");
  const config = getGeminiConfig();
  const client = new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { retryOptions: { attempts: 1 } } });

  return async function* stream({ system, turns, signal }) {
    let response;
    try {
      response = await client.models.generateContentStream({
        model: config.model,
        contents: turns.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
        config: {
          systemInstruction: system,
          maxOutputTokens: ASSISTANT_MAX_OUTPUT_TOKENS,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          abortSignal: signal,
          httpOptions: { timeout: ASSISTANT_TIMEOUT_MS },
        },
      });
    } catch (error) {
      if (error instanceof ApiError) throw classifyGeminiError(error.status, error.message).appError;
      throw error;
    }
    for await (const chunk of response) {
      if (chunk.promptFeedback?.blockReason) throw new AppError("llm_failed", `prompt blocked (${chunk.promptFeedback.blockReason})`);
      const text = chunk.candidates?.[0]?.content?.parts
        ?.filter((part) => typeof part.text === "string" && !part.thought)
        .map((part) => part.text)
        .join("");
      if (text) yield text;
    }
  };
}
