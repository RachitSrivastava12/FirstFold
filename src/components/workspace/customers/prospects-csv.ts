import type { Prospect } from "@/lib/intelligence/prospects";

const COLUMNS = [
  "Company", "Website", "Segment", "Why it fits", "Observed signal", "Fit",
  "Workflow", "Evidence URLs", "Role to approach", "Outreach draft", "Researched at",
];

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  // Spreadsheet apps can execute formulas even when the cell is quoted.
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function prospectsCsv(prospects: Prospect[]): string {
  const rows = prospects.map((prospect) => [
    prospect.companyName,
    prospect.websiteUrl,
    prospect.segment,
    prospect.whyItMightBenefit,
    prospect.signal?.summary ?? "",
    prospect.fit,
    prospect.useCase,
    prospect.evidence.map((item) => item.url).join(" "),
    prospect.approachRole,
    prospect.outreachDraft ?? "",
    prospect.researchedAt,
  ]);
  return [COLUMNS, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadProspectsCsv(prospects: Prospect[]): void {
  const blob = new Blob(["\uFEFF", prospectsCsv(prospects)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "firstfold-prospects.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
