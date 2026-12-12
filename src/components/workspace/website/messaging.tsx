import { ArrowRight, CircleCheck, CircleDashed } from "lucide-react";
import { CopyButton } from "@/components/workspace/copy-button";
import { SectionTitle } from "@/components/workspace/section-title";
import type { MessagingRewrite, WebsiteAssessment } from "@/lib/intelligence/schema";
import { cn } from "@/lib/utils";

type Field = { key: keyof WebsiteAssessment["messaging"]; label: string; noun: string };

const FIELDS: Field[] = [
  { key: "headline", label: "Headline", noun: "headline" },
  { key: "subheadline", label: "Supporting line", noun: "supporting line" },
  { key: "primaryCta", label: "Main button", noun: "main button label" },
];

/** Everything worth testing, as one block of text ready to paste. */
export function suggestionsAsText(messaging: WebsiteAssessment["messaging"]): string | null {
  const lines = FIELDS.flatMap((field) => {
    const rewrite = messaging[field.key];
    return rewrite.verdict === "revise" && rewrite.proposed ? [`${field.label}: ${rewrite.proposed}`] : [];
  });
  return lines.length > 0 ? lines.join("\n") : null;
}

/** Section E: the hero copy as it is today next to what's worth testing. */
export function MessagingTransformation({ messaging }: { messaging: WebsiteAssessment["messaging"] }) {
  const all = suggestionsAsText(messaging);
  const revisions = FIELDS.filter((field) => messaging[field.key].verdict === "revise").length;
  const kept = FIELDS.filter((field) => messaging[field.key].verdict === "keep");

  if (revisions === 0 && kept.length > 0) {
    const reason = kept.map((field) => messaging[field.key].rationale).find(Boolean);
    const unsure = FIELDS.filter((field) => messaging[field.key].verdict !== "keep");
    return (
      <section aria-labelledby="messaging-title" className="mt-14">
        <div className="flex items-start gap-3 rounded-[1.25rem] bg-leaf-soft/55 px-5 py-4">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-leaf" />
          <div className="min-w-0">
            <h2 id="messaging-title" className="font-semibold">
              Your hero copy is working
            </h2>
            <p className="mt-0.5 text-sm leading-relaxed text-muted text-pretty">
              We&apos;d keep the {kept.map((field) => field.noun).join(", ").replace(/, ([^,]*)$/, " and $1")} as they are.
              {reason ? ` ${reason}` : ""}
              {unsure.length > 0 ? ` We couldn't judge the ${unsure.map((field) => field.noun).join(" or ")} from what we read.` : ""}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="messaging-title" className="mt-14">
      <SectionTitle
        id="messaging-title"
        description={
          revisions > 0
            ? "Suggestions to test with real visitors, not guaranteed improvements. Where your current copy already works, we say so."
            : "We'd keep your hero copy as it is. Here's why."
        }
        aside={all ? <CopyButton text={all} label="Copy all suggestions" description="every suggested change" /> : null}
      >
        Messaging, before and after
      </SectionTitle>

      <div className="mt-5 overflow-hidden rounded-[1.25rem] border border-sand-deep/80 bg-white shadow-tile">
        <div aria-hidden="true" className="hidden grid-cols-[8.5rem_minmax(0,1fr)_1.5rem_minmax(0,1fr)] gap-4 border-b border-sand-deep/60 bg-cream/60 px-5 py-2.5 font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase md:grid">
          <span />
          <span>On your site today</span>
          <span />
          <span>Worth testing</span>
        </div>
        <dl>
          {FIELDS.map((field) => (
            <Row key={field.key} field={field} rewrite={messaging[field.key]} />
          ))}
        </dl>
      </div>
    </section>
  );
}

function Row({ field, rewrite }: { field: Field; rewrite: MessagingRewrite }) {
  const isHeadline = field.key === "headline";
  const isCta = field.key === "primaryCta";

  return (
    <div className="grid gap-3 border-t border-sand-deep/60 px-5 py-5 first:border-t-0 md:grid-cols-[8.5rem_minmax(0,1fr)_1.5rem_minmax(0,1fr)] md:gap-4">
      <dt className="font-mono text-[0.6875rem] tracking-[0.08em] text-muted uppercase md:pt-1">{field.label}</dt>

      <dd className="min-w-0">
        <span className="mb-1 block text-xs text-faint md:hidden">On your site today</span>
        {rewrite.current ? (
          isCta ? (
            <span className="inline-flex rounded-full border border-ink/20 px-3 py-1 text-sm font-semibold text-muted">
              {rewrite.current.text}
            </span>
          ) : (
            <p className={cn("text-muted text-pretty", isHeadline ? "font-display text-lg leading-snug font-bold tracking-tight" : "text-sm leading-relaxed")}>
              {rewrite.current.text}
            </p>
          )
        ) : (
          <p className="text-sm text-faint italic">We couldn&apos;t identify your current {field.noun} on the pages we read.</p>
        )}
      </dd>

      <dd aria-hidden="true" className="hidden justify-center pt-1.5 text-faint md:flex">
        <ArrowRight className="size-4" />
      </dd>

      <dd className="min-w-0">
        <span className="mb-1 block text-xs text-faint md:hidden">Worth testing</span>
        {rewrite.verdict === "revise" && rewrite.proposed ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              {isCta ? (
                <span className="inline-flex rounded-full bg-ink px-3 py-1 text-sm font-semibold text-cream">{rewrite.proposed}</span>
              ) : (
                <p className={cn("text-pretty", isHeadline ? "font-display text-lg leading-snug font-bold tracking-tight" : "text-sm leading-relaxed font-medium")}>
                  <span className="bg-[linear-gradient(transparent_62%,var(--color-sun-soft)_62%)]">{rewrite.proposed}</span>
                </p>
              )}
              <CopyButton text={rewrite.proposed} description={`suggested ${field.noun}`} />
            </div>
            {rewrite.rationale ? <p className="text-xs leading-relaxed text-muted">{rewrite.rationale}</p> : null}
          </div>
        ) : rewrite.verdict === "keep" ? (
          <div className="flex flex-col gap-1">
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <CircleCheck aria-hidden="true" className="size-4 text-leaf" />
              Keep it
            </p>
            {rewrite.rationale ? <p className="text-xs leading-relaxed text-muted">{rewrite.rationale}</p> : null}
          </div>
        ) : (
          <p className="inline-flex items-center gap-1.5 text-sm text-muted">
            <CircleDashed aria-hidden="true" className="size-4 text-faint" />
            Not enough evidence to suggest a change.
          </p>
        )}
      </dd>
    </div>
  );
}
