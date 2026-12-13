/**
 * Formatting shared by server and client. Fixed locale and time zone, so the
 * server and the browser always produce the same string (no hydration drift).
 */
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : DATE.format(date);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * When a signed screenshot URL stops working (Firecrawl's links carry an
 * `Expires` timestamp in seconds). Null when the URL doesn't say.
 */
export function signedUrlExpiry(url: string): Date | null {
  try {
    const expires = Number(new URL(url).searchParams.get("Expires"));
    return Number.isFinite(expires) && expires > 0 ? new Date(expires * 1000) : null;
  } catch {
    return null;
  }
}

/** "10 research credits", "1 research credit". */
export function credits(count: number): string {
  return plural(count, "research credit");
}

/**
 * When something becomes available, relative to now in the reader's time
 * zone: "today at 3:10 PM", "tomorrow at 11:43 AM", "Wed 16 Dec at 9:05 AM".
 * Client-side only (it depends on the browser's clock and zone).
 */
export function formatAvailableAt(iso: string, now = Date.now()): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "soon";
  const time = when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(when) - day(new Date(now))) / 86_400_000);
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  return `${when.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} at ${time}`;
}
