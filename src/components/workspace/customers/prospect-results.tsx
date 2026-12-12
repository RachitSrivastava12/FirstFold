"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Drawer } from "@/components/workspace/drawer";
import { ProspectDetail } from "@/components/workspace/customers/prospect-detail";
import { downloadProspectsCsv } from "@/components/workspace/customers/prospects-csv";
import { researchDate } from "@/components/workspace/customers/research-date";
import type { Prospect, ProspectResearch } from "@/lib/intelligence/prospects";

export function ProspectResults({ result }: { result: ProspectResearch }) {
  const [segment, setSegment] = useState("all");
  const [fit, setFit] = useState("all");
  const [selected, setSelected] = useState<Prospect | null>(null);
  const segments = [...new Set(result.prospects.map((item) => item.segment))];
  const filtered = useMemo(
    () => result.prospects.filter(
      (item) => (segment === "all" || item.segment === segment) && (fit === "all" || item.fit === fit),
    ),
    [result.prospects, segment, fit],
  );

  return (
    <section aria-label="Prospect research results">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">
            {result.prospects.length
              ? `${result.prospects.length} verified ${result.prospects.length === 1 ? "company" : "companies"}`
              : "No suitable prospects found"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {result.completeness === "partial" ? "Partial research" : "Research complete"}
            {" · "}{researchDate(result.generatedAt)}
            {" · "}{result.stats.candidates} candidates checked
          </p>
        </div>
        {result.prospects.length > 0 && (
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => downloadProspectsCsv(filtered)}
            className={
              "inline-flex items-center gap-2 rounded-full border border-ink/20 " +
              "bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
            }
          >
            <Download className="size-4" /> Export filtered CSV
          </button>
        )}
      </div>
      {result.prospects.length > 0 && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            {result.segments.map((item) => (
              <span key={item.name} className="rounded-full border border-sand-deep bg-white px-3 py-1 text-xs">
                {item.name} · {result.prospects.filter((prospect) => prospect.segment === item.name).length}
              </span>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <label className="text-xs font-semibold text-muted">
              Segment
              <select
                aria-label="Filter by segment"
                value={segment}
                onChange={(event) => setSegment(event.target.value)}
                className="ml-2 max-w-[18rem] rounded-lg border border-sand-deep bg-white p-2 text-ink"
              >
                <option value="all">All</option>
                {segments.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted">
              Fit
              <select
                aria-label="Filter by fit"
                value={fit}
                onChange={(event) => setFit(event.target.value)}
                className="ml-2 rounded-lg border border-sand-deep bg-white p-2 text-ink"
              >
                <option value="all">All</option>
                <option value="strong">Strong</option>
                <option value="possible">Possible</option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-xs text-muted">
            {filtered.length} shown · Fit describes workflow relevance, not purchase intent.
          </p>
          <div
            role="region"
            aria-label="Prospects table, scroll horizontally to see all columns"
            tabIndex={0}
            className="mt-3 overflow-x-auto rounded-xl border border-sand-deep bg-white"
          >
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="bg-sand/50 text-xs uppercase text-muted">
                <tr>
                  {["Company", "Segment", "Why it fits", "Observed signal", "Fit", "Details"].map((heading) => (
                    <th key={heading} scope="col" className="p-3">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((prospect) => (
                  <ProspectRow key={prospect.domain} prospect={prospect} onDetails={() => setSelected(prospect)} />
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 && <p className="mt-3 text-sm text-muted">No prospects match these filters.</p>}
        </>
      )}
      <ResearchMethod result={result} />
      <Drawer
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.companyName ?? "Prospect"}
        description={selected?.segment}
      >
        {selected && <ProspectDetail prospect={selected} />}
      </Drawer>
    </section>
  );
}

function ProspectRow({ prospect, onDetails }: { prospect: Prospect; onDetails: () => void }) {
  return (
    <tr className="border-t border-sand-deep/70 align-top">
      <th scope="row" className="p-3 font-semibold">
        {prospect.companyName}
        <span className="block text-xs font-normal text-muted">{prospect.domain}</span>
      </th>
      <td className="p-3">{prospect.segment}</td>
      <td className="max-w-64 p-3">{prospect.whyItMightBenefit}</td>
      <td className="max-w-56 p-3">{prospect.signal?.summary ?? "No specific public signal found"}</td>
      <td className="p-3 capitalize">{prospect.fit}</td>
      <td className="p-3">
        <button type="button" onClick={onDetails} className="font-semibold text-scribble underline">
          View details
        </button>
      </td>
    </tr>
  );
}

function ResearchMethod({ result }: { result: ProspectResearch }) {
  return (
    <details className="mt-5 text-sm text-muted">
      <summary className="cursor-pointer font-semibold text-ink">Method and limitations</summary>
      <p className="mt-2">
        Public company websites were searched and read. Identity, quotations and source URLs were checked.
        Fit and outreach are interpretations; unmet need and buying intent require separate evidence.
      </p>
      <p className="mt-2">
        {result.stats.queries} queries · {result.stats.pagesRead} pages read · estimated{" "}
        {result.usage.searchCredits} search and {result.usage.scrapeCredits} scrape credits.
      </p>
      {result.limitations.map((item) => <p key={item} className="mt-1">· {item}</p>)}
    </details>
  );
}
