/** Stable across server and browser time zones, so client hydration stays intact. */
export function researchDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
