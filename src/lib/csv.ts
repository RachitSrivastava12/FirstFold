/** One CSV cell, quoted, with formula injection neutralised. */
export function csvCell(value: unknown): string {
  const text = String(value ?? "");
  // Spreadsheet apps can execute formulas even when the cell is quoted.
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
