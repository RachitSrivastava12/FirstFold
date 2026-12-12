import { getGeminiConfig, getLlmProvider, getOpenRouterConfig } from "@/lib/server/env";
import { createGeminiProvider } from "@/lib/server/llm/gemini";
import { createOpenRouterProvider } from "@/lib/server/llm/openrouter";
import { runStructured, type LlmProvider, type StructuredRequest, type StructuredResult } from "@/lib/server/llm/structured";

export type { StructuredRequest, StructuredResult } from "@/lib/server/llm/structured";

/**
 * The LLM service used by the pipeline. Gemini (direct) by default;
 * OpenRouter only when LLM_PROVIDER=openrouter. Exactly one provider is used
 * per deployment, chosen by configuration: a failing or rate-limited provider
 * is never silently replaced by another (possibly paid) one.
 */
export function getLlmProviderInstance(): LlmProvider {
  return getLlmProvider() === "openrouter"
    ? createOpenRouterProvider(getOpenRouterConfig())
    : createGeminiProvider(getGeminiConfig());
}

export async function generateStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
  return runStructured(getLlmProviderInstance(), request);
}
