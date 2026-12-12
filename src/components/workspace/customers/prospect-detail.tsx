import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { CopyButton } from "@/components/workspace/copy-button";
import { researchDate } from "@/components/workspace/customers/research-date";
import type { Prospect } from "@/lib/intelligence/prospects";

export function ProspectDetail({ prospect }: { prospect: Prospect }) {
  const draft = prospect.outreachDraft ?? prospect.outreachAngle;
  return (
    <div className="space-y-5 text-sm">
      <p className="text-xs text-muted">Researched {researchDate(prospect.researchedAt)}</p>
      <Detail title="Verified company identity">
        {prospect.companyName} ·{" "}
        <a href={prospect.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-scribble underline">
          {prospect.domain} ↗
        </a>
      </Detail>
      <Detail title="What the company does">{prospect.description}</Detail>
      <Detail title="Relevant observed workflow">{prospect.useCase}</Detail>
      <Detail title="Potential product fit">
        {prospect.fit === "strong" ? "Direct workflow match" : "Possible workflow match"} ·{" "}
        {prospect.whyItMightBenefit}
      </Detail>
      <Detail title="Evidence of unmet need">
        {prospect.signal?.type === "public_problem"
          ? "A public quote was classified as a problem. Review its source to assess whether the need is unmet."
          : "No unmet need was verified."}
      </Detail>
      <Detail title="Buying intent">
        {prospect.intent === "public_signal"
          ? "A public tool request was observed. Confirm that it is current and relevant before outreach."
          : "No buying intent was verified."}
      </Detail>
      <section>
        <h3 className="font-semibold">Public evidence</h3>
        {prospect.evidence.map((item) => (
          <blockquote key={item.url + item.quote} className="mt-2 border-l-2 border-sun pl-3">
            <p>“{item.quote}”</p>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block break-all text-xs text-scribble underline"
            >
              {item.pageTitle ?? item.url} ↗
            </a>
          </blockquote>
        ))}
        {prospect.signal && (
          <p className="mt-3">
            Observed signal: {prospect.signal.summary}{" "}
            <a
              href={prospect.signal.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-scribble underline"
            >
              Source ↗
            </a>
          </p>
        )}
      </section>
      <Detail title="Who to approach">
        {prospect.approachRole}
        {prospect.publicContact && (
          <a
            href={prospect.publicContact.url}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-2 text-scribble underline"
          >
            Public contact page ↗
          </a>
        )}
      </Detail>
      <section>
        <h3 className="font-semibold">Suggested outreach</h3>
        <p className="mt-1 text-muted">Draft for your review. Nothing is sent automatically.</p>
        <p className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-4">{draft}</p>
        <CopyButton text={draft} label="Copy draft" className="mt-2" />
      </section>
      <a
        href={prospect.websiteUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-scribble underline"
      >
        <Search className="size-3" /> Company website ↗
      </a>
    </div>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-muted">{children}</p>
    </section>
  );
}
