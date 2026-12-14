import { z } from "zod";

/**
 * Ask FirstFold: the workspace assistant. Shared by the drawer (client) and
 * the route (server) so both agree on pages, suggestions and limits.
 *
 * The assistant only reads. It never starts research, spends research
 * credits, or changes the tracker, plan or payments.
 */

export const ASSISTANT_PAGES = ["overview", "opportunities", "intelligence", "website", "tracker"] as const;
export type AssistantPage = (typeof ASSISTANT_PAGES)[number];

export const ASSISTANT_PAGE_LABELS: Record<AssistantPage, string> = {
  overview: "Overview",
  opportunities: "Opportunities",
  intelligence: "Market Intelligence",
  website: "Website Review",
  tracker: "Tracker",
};

export const ASSISTANT_SUGGESTIONS: Record<AssistantPage, readonly string[]> = {
  overview: ["What should I do first this week?", "Summarise what FirstFold found about my product.", "Who is my most promising customer segment?"],
  opportunities: ["Which prospects should I approach first?", "Why would these companies need my product?", "Draft an outreach message for a specific prospect."],
  intelligence: ["How can I differentiate my product?", "What pricing strategy should I consider?", "Which market opportunities are supported by evidence?"],
  website: ["Rewrite my homepage headline.", "Which website change should I prioritise?", "How can I communicate my value proposition more clearly?"],
  tracker: ["Which saved prospect should I follow up with?", "Draft a personalised follow-up.", "Help me prioritise my outreach."],
};

/** Bounds on what a request may carry. */
export const ASSISTANT_LIMITS = {
  /** Characters in one question. */
  messageChars: 1_500,
  /** Earlier messages sent back with a question (user and assistant together). */
  historyMessages: 10,
  /** Characters kept of each earlier assistant answer. */
  historyAnswerChars: 3_000,
  /** Request body size in bytes. */
  bodyBytes: 40_000,
  /** Questions per account per day. */
  dailyExplorer: 20,
  dailyFounderPass: 80,
  /** Questions per account in a short burst window. */
  burst: 6,
  burstWindowSeconds: 120,
} as const;

export const assistantRequestSchema = z.object({
  page: z.enum(ASSISTANT_PAGES),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(20_000),
      }),
    )
    .min(1)
    .max(40),
});
export type AssistantRequest = z.infer<typeof assistantRequestSchema>;
export type AssistantMessage = AssistantRequest["messages"][number];

/** Marks an error after streaming began: the text after it is an error code. Never produced by the model. */
export const STREAM_ERROR_MARKER = "\u0000FF_ERROR:";

export type AssistantErrorCode = "auth_required" | "not_found" | "not_ready" | "invalid_request" | "rate_limited" | "daily_limit" | "unavailable" | "failed";

export type AssistantErrorBody = { error: { code: AssistantErrorCode; message: string; retryAfterSeconds?: number } };

export function assistantPageFromPathname(pathname: string | null): AssistantPage | null {
  const slug = pathname?.match(/^\/analyse\/[^/]+\/([a-z]+)\/?$/)?.[1];
  return ASSISTANT_PAGES.find((page) => page === slug) ?? null;
}
