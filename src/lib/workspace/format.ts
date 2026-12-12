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
