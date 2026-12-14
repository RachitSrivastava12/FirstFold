import type { ReactNode } from "react";

/**
 * A small Markdown renderer for assistant answers. It builds React elements
 * directly (never HTML strings), so model output can't inject markup or
 * scripts. Supported: headings, paragraphs, bullet and numbered lists,
 * blockquotes, fenced code, **bold**, *italic*, `code` and [links](https://…).
 * Links are kept only for http(s) URLs and open in a new tab.
 */

export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

const INLINE = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_|https?:\/\/[^\s)]+)/g;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const id = `${key}-${index++}`;
    if (token.startsWith("**")) out.push(<strong key={id} className="font-semibold">{inline(token.slice(2, -2), id)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={id} className="rounded bg-sand px-1 py-0.5 font-mono text-[0.85em]">{token.slice(1, -1)}</code>);
    else if (token.startsWith("[")) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? [];
      const safe = href ? safeHref(href) : null;
      out.push(safe ? <ExternalLink key={id} href={safe}>{label}</ExternalLink> : label ?? token);
    } else if (token.startsWith("http")) {
      const trimmed = token.replace(/[.,;:!?]+$/, "");
      const safe = safeHref(trimmed);
      out.push(safe ? <ExternalLink key={id} href={safe}>{trimmed}</ExternalLink> : trimmed);
      if (trimmed.length < token.length) out.push(token.slice(trimmed.length));
    } else out.push(<em key={id}>{inline(token.slice(1, -1), id)}</em>);
    last = start + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="break-words text-scribble underline decoration-scribble/40 underline-offset-2 hover:decoration-scribble">
      {children}
    </a>
  );
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length) {
      const key = `p${blocks.length}`;
      blocks.push(<p key={key}>{inline(paragraph.join(" "), key)}</p>);
      paragraph = [];
    }
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flush();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) code.push(lines[index++]);
      index += 1;
      blocks.push(<pre key={`c${blocks.length}`} className="overflow-x-auto rounded-xl bg-sand/70 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{code.join("\n")}</pre>);
      continue;
    }
    if (!trimmed) {
      flush();
      index += 1;
      continue;
    }
    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flush();
      const key = `h${blocks.length}`;
      blocks.push(<p key={key} className="pt-1 font-display text-[0.95rem] font-bold tracking-tight">{inline(heading[2], key)}</p>);
      index += 1;
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flush();
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) quote.push(lines[index++].trim().replace(/^>\s?/, ""));
      const key = `q${blocks.length}`;
      blocks.push(<blockquote key={key} className="border-l-2 border-sun pl-3 text-ink/85">{inline(quote.join(" "), key)}</blockquote>);
      continue;
    }
    const listMatch = trimmed.match(/^([-*•]|\d+[.)])\s+/);
    if (listMatch) {
      flush();
      const ordered = /\d/.test(listMatch[1]);
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        const item = current.match(/^([-*•]|\d+[.)])\s+(.*)$/);
        if (item && /\d/.test(item[1]) === ordered) items.push(item[2]);
        else if (current && !item && items.length && /^\s{2,}/.test(lines[index])) items[items.length - 1] += ` ${current}`;
        else break;
        index += 1;
      }
      const key = `l${blocks.length}`;
      const children = items.map((item, i) => <li key={`${key}-${i}`}>{inline(item, `${key}-${i}`)}</li>);
      blocks.push(ordered ? <ol key={key} className="list-decimal space-y-1 pl-5">{children}</ol> : <ul key={key} className="list-disc space-y-1 pl-5 marker:text-faint">{children}</ul>);
      continue;
    }
    paragraph.push(trimmed);
    index += 1;
  }
  flush();
  return <div className="space-y-2.5 text-[0.9375rem] leading-relaxed break-words">{blocks}</div>;
}
