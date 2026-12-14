"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp, MessageCircleQuestion, RotateCcw, Square, Trash2, X } from "lucide-react";
import { Markdown } from "@/components/workspace/assistant/markdown";
import {
  ASSISTANT_LIMITS,
  ASSISTANT_PAGE_LABELS,
  ASSISTANT_SUGGESTIONS,
  assistantPageFromPathname,
  STREAM_ERROR_MARKER,
  type AssistantErrorBody,
  type AssistantPage,
} from "@/lib/assistant";
import { cn } from "@/lib/utils";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "done" | "streaming" | "error" | "stopped";
  error?: string;
  signIn?: boolean;
};

const STREAM_ERRORS: Record<string, string> = {
  unavailable: "Ask FirstFold is unavailable right now. Please try again shortly.",
  failed: "The answer was interrupted. Please try again.",
};

const storageKey = (analysisId: string) => `ff-assistant:${analysisId}`;

function loadConversation(analysisId: string): Message[] {
  try {
    const raw = sessionStorage.getItem(storageKey(analysisId));
    const parsed = raw ? (JSON.parse(raw) as Message[]) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item.status !== "streaming").slice(-30) : [];
  } catch {
    return [];
  }
}

/**
 * Ask FirstFold: a conversational drawer on workspace pages. It sends only
 * the page the founder is on and the conversation; the server reads the
 * workspace itself. The conversation lives in this browser tab's session.
 */
export function AskFirstFold({ analysisId, productName }: { analysisId: string; productName: string }) {
  const page = assistantPageFromPathname(usePathname());
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loaded, setLoaded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const titleId = useId();
  const busy = messages.some((message) => message.status === "streaming");

  useEffect(() => {
    // sessionStorage is browser-only: read it after mount so server and client render the same markup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessages(loadConversation(analysisId));
    setLoaded(true);
  }, [analysisId]);

  useEffect(() => {
    if (!loaded) return;
    try {
      sessionStorage.setItem(storageKey(analysisId), JSON.stringify(messages.filter((item) => item.status !== "streaming").slice(-30)));
    } catch {
      // Storage full or disabled: the conversation still works in memory.
    }
  }, [analysisId, loaded, messages]);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal?.();
      requestAnimationFrame(() => input.current?.focus());
    }
    if (!open && element.open) element.close?.();
  }, [open]);

  useEffect(() => {
    list.current?.scrollTo?.({ top: list.current.scrollHeight });
  }, [messages, open]);

  useEffect(() => () => controller.current?.abort(), []);

  const send = useCallback(
    async (question: string, base: Message[]) => {
      if (!page) return;
      const text = question.trim();
      if (!text || text.length > ASSISTANT_LIMITS.messageChars) return;
      const user: Message = { id: crypto.randomUUID(), role: "user", content: text, status: "done" };
      const reply: Message = { id: crypto.randomUUID(), role: "assistant", content: "", status: "streaming" };
      const history = [...base, user];
      setMessages([...history, reply]);
      setDraft("");

      const update = (patch: Partial<Message>) => setMessages((current) => current.map((item) => (item.id === reply.id ? { ...item, ...patch } : item)));
      const abort = new AbortController();
      controller.current = abort;
      let content = "";
      try {
        const response = await fetch(`/api/analyses/${analysisId}/assistant`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: abort.signal,
          body: JSON.stringify({
            page,
            messages: history
              // Drop failed answers and the questions they belonged to.
              .filter((item, i) => (item.role === "user" ? history[i + 1]?.status !== "error" : item.status === "done" || (item.status === "stopped" && item.content)))
              .slice(-(ASSISTANT_LIMITS.historyMessages + 1))
              .map((item) => ({ role: item.role, content: item.content.slice(0, ASSISTANT_LIMITS.historyAnswerChars) })),
          }),
        });
        if (!response.ok || !response.body) {
          const body = (await response.json().catch(() => null)) as AssistantErrorBody | null;
          update({ status: "error", error: body?.error.message ?? "Ask FirstFold couldn’t answer. Please try again.", signIn: body?.error.code === "auth_required" });
          return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          content += decoder.decode(value, { stream: true });
          const marker = content.indexOf(STREAM_ERROR_MARKER);
          if (marker !== -1) {
            const code = content.slice(marker + STREAM_ERROR_MARKER.length).trim();
            update({ content: content.slice(0, marker), status: "error", error: STREAM_ERRORS[code] ?? STREAM_ERRORS.failed });
            return;
          }
          update({ content });
        }
        update({ content, status: "done" });
      } catch {
        if (abort.signal.aborted) update({ content, status: "stopped" });
        else update({ content, status: "error", error: "Connection lost. Check your network and try again." });
      } finally {
        if (controller.current === abort) controller.current = null;
      }
    },
    [analysisId, page],
  );

  if (!page) return null;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!busy) void send(draft, messages);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const retry = (failedId: string) => {
    const index = messages.findIndex((item) => item.id === failedId);
    const question = messages[index - 1];
    if (index < 1 || question?.role !== "user" || busy) return;
    void send(question.content, messages.slice(0, index - 1));
  };

  const clear = () => {
    controller.current?.abort();
    setMessages([]);
    input.current?.focus();
  };

  const remaining = ASSISTANT_LIMITS.messageChars - draft.length;
  const suggestions = ASSISTANT_SUGGESTIONS[page as AssistantPage];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-ink bg-sun px-4 text-sm font-bold text-ink shadow-tile transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.98] sm:right-6 lg:bottom-6"
      >
        <MessageCircleQuestion aria-hidden="true" className="size-4" />
        Ask FirstFold
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-ink/30 backdrop:backdrop-blur-[2px] sm:w-[min(30rem,100vw)]"
      >
        {open ? (
          <div className="flex h-full flex-col overflow-hidden border-l border-sand-deep bg-cream text-ink shadow-lift">
            <div className="flex items-start justify-between gap-3 border-b border-sand-deep/70 px-5 py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-lg font-bold tracking-tight">Ask FirstFold</h2>
                <p className="mt-0.5 truncate text-sm text-muted">
                  <span className="font-semibold text-ink">{productName}</span> · {ASSISTANT_PAGE_LABELS[page]}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && (
                  <button type="button" onClick={clear} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-muted transition-colors hover:bg-sand hover:text-ink">
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    Clear
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} className="inline-flex size-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink">
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Close</span>
                </button>
              </div>
            </div>

            <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-5 py-5" aria-live="polite" aria-busy={busy}>
              {messages.length === 0 ? (
                <div>
                  <p className="font-hand text-xl text-scribble">Already knows your product</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted text-pretty">
                    Ask about your workspace. Answers use your website analysis and the research you can see, with sources, and say clearly what is verified and what is a hypothesis.
                  </p>
                  <p className="mt-5 font-mono text-[0.6875rem] tracking-wider text-faint uppercase">Try asking</p>
                  <ul className="mt-2 space-y-2">
                    {suggestions.map((suggestion) => (
                      <li key={suggestion}>
                        <button
                          type="button"
                          onClick={() => void send(suggestion, messages)}
                          className="w-full rounded-2xl border border-sand-deep bg-white px-4 py-3 text-left text-sm font-medium transition-colors hover:border-ink/40 hover:bg-sun-soft/40"
                        >
                          {suggestion}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ol className="space-y-4">
                  {messages.map((message) => (
                    <li key={message.id} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}>
                      {message.role === "user" ? (
                        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-cream">
                          <span className="sr-only">You: </span>
                          {message.content}
                        </p>
                      ) : (
                        <div className="w-full rounded-2xl rounded-bl-md border border-sand-deep bg-white px-4 py-3">
                          <span className="sr-only">Ask FirstFold: </span>
                          {message.content ? <Markdown text={message.content} /> : null}
                          {message.status === "streaming" && !message.content && (
                            <p className="flex items-center gap-2 text-sm text-muted">
                              <span aria-hidden="true" className="flex gap-1">
                                <span className="size-1.5 animate-pulse rounded-full bg-scribble" />
                                <span className="size-1.5 animate-pulse rounded-full bg-scribble [animation-delay:150ms]" />
                                <span className="size-1.5 animate-pulse rounded-full bg-scribble [animation-delay:300ms]" />
                              </span>
                              Reading your workspace…
                            </p>
                          )}
                          {message.status === "stopped" && <p className="mt-2 text-xs text-muted">Stopped.</p>}
                          {message.status === "error" && (
                            <div role="alert" className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-danger">
                              <span>{message.error}</span>
                              {message.signIn ? (
                                <a href={`/signin?next=${encodeURIComponent(`/analyse/${analysisId}/${page}`)}`} className="font-semibold text-ink underline underline-offset-2">Sign in</a>
                              ) : (
                                <button type="button" onClick={() => retry(message.id)} disabled={busy} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-sand-deep bg-white px-3 text-xs font-semibold text-ink hover:border-ink/40 disabled:opacity-50">
                                  <RotateCcw aria-hidden="true" className="size-3" />
                                  Retry
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <form onSubmit={submit} className="border-t border-sand-deep/70 bg-white/60 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <label htmlFor={`${titleId}-input`} className="sr-only">Ask a question about your workspace</label>
              <div className="flex items-end gap-2 rounded-2xl border border-sand-deep bg-white p-1.5 focus-within:border-ink/50">
                <textarea
                  id={`${titleId}-input`}
                  ref={input}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value.slice(0, ASSISTANT_LIMITS.messageChars))}
                  onKeyDown={onKeyDown}
                  rows={2}
                  maxLength={ASSISTANT_LIMITS.messageChars}
                  placeholder={`Ask about ${productName}…`}
                  className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2.5 py-2 text-[0.9375rem] outline-none placeholder:text-faint"
                />
                {busy ? (
                  <button type="button" onClick={() => controller.current?.abort()} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white text-ink hover:bg-sand">
                    <Square aria-hidden="true" className="size-3.5 fill-current" />
                    <span className="sr-only">Stop answer</span>
                  </button>
                ) : (
                  <button type="submit" disabled={!draft.trim()} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-cream transition-opacity hover:bg-ink/85 disabled:opacity-35">
                    <ArrowUp aria-hidden="true" className="size-4" />
                    <span className="sr-only">Send</span>
                  </button>
                )}
              </div>
              <p className="mt-2 flex justify-between gap-3 text-[0.75rem] leading-snug text-faint">
                <span>
                  Read-only · no research credits used · {ASSISTANT_LIMITS.dailyExplorer} questions a day on Explorer, {ASSISTANT_LIMITS.dailyFounderPass} on Founder Pass
                </span>
                {remaining < 200 && <span className="shrink-0 tabular-nums">{remaining}</span>}
              </p>
            </form>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
