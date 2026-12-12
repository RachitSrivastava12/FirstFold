import Link from "next/link";
import { ArrowUpRight, Lock } from "lucide-react";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { PRICING_MODEL_LABELS, strategyBuyerModel, type Competitor, type ResearchStrategy } from "@/lib/intelligence/opportunities";
import type { OpportunityPayload } from "@/lib/server/opportunity-access";
import type { WebsiteHints } from "@/components/workspace/opportunities/opportunity-experience";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<Competitor["kind"], string> = { direct: "Direct", adjacent: "Adjacent", substitute: "Substitute", open_source: "Open source" };

/**
 * Market intelligence from this workspace's research: competitors verified on
 * their own sites, pain points from verified public discussions, and gaps and
 * experiments that cite them. Website-only hypotheses appear only as a
 * labelled fallback before research has run.
 */
export function MarketIntelligence({ analysisId, payload, hints, ownPricing, fallback }: {
  analysisId: string;
  payload: OpportunityPayload;
  hints: WebsiteHints;
  ownPricing: string | null;
  fallback: { segments: Array<{ audience: string; useCase: string; why: string; howToValidate: string }>; experiments: Array<{ change: string; hypothesis: string; howToTest: string }> };
}) {
  const research = payload.research;
  const result = research?.result ?? null;
  const live = research?.live ?? null;
  const competitors = result?.competitors ?? live?.competitors ?? [];
  const substitutes = result?.substitutes ?? live?.substitutes ?? [];
  const strategy: ResearchStrategy | null = result?.strategy ?? live?.strategy ?? null;
  const market = result?.market ?? null;
  const running = research && (research.status === "queued" || research.status === "running");
  const { restricted, entitlement } = payload;

  return (
    <div className="workspace-container space-y-10 py-7 sm:py-9">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-deep pb-5">
        <div className="max-w-2xl">
          <p className="font-mono text-xs tracking-wider text-scribble uppercase">Market intelligence</p>
          <h2 className="mt-2 font-display text-3xl leading-tight font-bold tracking-tight">The alternatives your buyers already see</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Competitor facts come from their own pages, quoted and linked. Pain points come from public discussions this research verified. Anything inferred is labelled a hypothesis.
          </p>
          {strategy && <p className="mt-3 text-sm"><span className="rounded-full bg-sun-soft px-2.5 py-1 text-xs font-bold">{strategyBuyerModel(strategy, live?.developerAudience)}</span> <span className="text-muted">Buyer: {strategy.buyer}</span></p>}
        </div>
      </header>

      {!research && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-ink p-6 text-cream">
          <div className="max-w-xl">
            <p className="font-display text-xl font-bold">No market research yet</p>
            <p className="mt-1 text-sm text-cream/70">One research run checks competitors on their own sites, compares published pricing and collects real pain points. Your free run covers it.</p>
          </div>
          <Link href={`/analyse/${analysisId}/opportunities`} className="rounded-full bg-sun px-5 py-2.5 text-sm font-bold text-ink">Start research →</Link>
        </section>
      )}
      {running && (
        <p role="status" className="rounded-xl border border-sun bg-sun-soft/60 p-4 text-sm">
          Research is running. Competitors appear here as soon as they’re verified; pain points, gaps and experiments arrive when it finishes. <Link href={`/analyse/${analysisId}/opportunities`} className="font-semibold underline">See progress →</Link>
        </p>
      )}

      {/* Competitor landscape */}
      {(research || competitors.length > 0) && (
        <section>
          <SectionHead title="Competitor landscape" note={competitors.length ? `${competitors.length} verified on their own websites` : undefined} />
          {competitors.length ? (
            <CompetitorTable competitors={competitors} restricted={restricted.competitorDetails} />
          ) : (
            <Empty text={running ? "Checking suggested competitors against their own websites…" : "No competitor could be confirmed on its own website in this run. Name the alternatives you lose deals to in Opportunities, and the next run will check them."} />
          )}
          {substitutes.length > 0 && <p className="mt-3 text-xs text-muted"><strong>Other ways people do this today (hypotheses, not verified):</strong> {substitutes.join(" · ")}</p>}
          {restricted.competitorDetails && !entitlement.founderPass && (
            <Upsell analysisId={analysisId} text="Founder Pass shows each competitor’s stated capabilities and published pricing, quoted from their own pages." />
          )}
        </section>
      )}

      {/* Pricing intelligence */}
      {competitors.some((item) => item.profile) && (entitlement.founderPass || !restricted.competitorDetails) && (
        <PricingComparison competitors={competitors} ownPricing={ownPricing} productName={hints.productName} />
      )}

      {/* Pain points */}
      {result && (
        <section>
          <SectionHead title="What buyers are struggling with" note="From public discussions, verified verbatim" />
          {market?.painPoints.length ? (
            <ol className="space-y-4">
              {market.painPoints.map((pain) => (
                <li key={pain.problem} className="border border-sand-deep bg-white p-5 shadow-tile">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={cn("rounded-full px-2.5 py-1 font-bold", pain.frequency === "repeated" ? "bg-sun-soft" : "border border-sand-deep")}>
                      {pain.frequency === "repeated" ? `Repeated · ${pain.independentSources} independent sources` : "Single source · an anecdote"}
                    </span>
                    <span className="rounded-full border border-sand-deep px-2.5 py-1 text-muted">
                      {pain.addressed === "direct" ? `${hints.productName} addresses it directly` : pain.addressed === "partial" ? `${hints.productName} addresses part of it` : "Fit unclear"}
                    </span>
                  </div>
                  <p className="mt-3 font-display text-lg leading-snug font-bold">{pain.problem}</p>
                  {pain.note && <p className="mt-1 text-sm text-muted">{pain.note}</p>}
                  <ul className="mt-3 space-y-2">
                    {pain.evidence.map((evidence) => (
                      <li key={evidence.url + evidence.excerpt} className="border-l-2 border-sun pl-3 text-sm text-muted">
                        <span className="line-clamp-3">“{evidence.excerpt}”</span>
                        <a href={evidence.url} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline">
                          {hostOf(evidence.url)}{evidence.publishedAt ? ` · ${new Date(evidence.publishedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })}` : ""} <ArrowUpRight aria-hidden="true" className="size-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <Empty text={market?.limitations[0] ?? "No public discussion met the evidence bar in this run. That is a finding: demand may live in private channels, or the problem may need different words."} />
          )}
          {restricted.painPoints > 0 && <Upsell analysisId={analysisId} text={`${restricted.painPoints} more ${restricted.painPoints === 1 ? "pain point" : "pain points"} from this research, with their sources.`} compact />}
        </section>
      )}

      {/* Market gaps */}
      {result && (entitlement.founderPass ? (
        <section>
          <SectionHead title="Possible gaps" note="Connecting pain points, competitors and your product" />
          {market?.gaps.length ? (
            <ul className="grid gap-4 md:grid-cols-2">
              {market.gaps.map((gap) => (
                <li key={gap.observation} className="border-t-2 border-sun bg-white p-5 shadow-tile">
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", gap.basis === "evidence" ? "bg-leaf-soft text-ink" : "border border-sand-deep text-muted")}>{gap.basis === "evidence" ? "Supported by evidence" : "Hypothesis to test"}</span>
                  <p className="mt-3 text-sm leading-relaxed">{gap.observation}</p>
                  {gap.supports.length > 0 && <p className="mt-2 text-xs text-muted">Based on: {gap.supports.join(" · ")}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="No gap was supported strongly enough to state. A competitor page not mentioning something is not evidence that it’s missing." />
          )}
        </section>
      ) : restricted.gaps > 0 ? (
        <section>
          <SectionHead title="Possible gaps" />
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-sand-deep bg-white/70 p-5">
            <p className="flex items-center gap-2 text-sm"><Lock aria-hidden="true" className="size-4" /> {restricted.gaps} market {restricted.gaps === 1 ? "gap" : "gaps"} identified from this research, each marked as evidence or hypothesis.</p>
            <UpgradeButton analysisId={analysisId} label="Unlock market gaps · $19" />
          </div>
        </section>
      ) : null)}

      {/* Experiments */}
      {result && (
        <section>
          <SectionHead title="Experiments worth running next" note="Each one cites the research behind it" />
          {market?.experiments.length ? (
            <div className="grid gap-4 lg:grid-cols-3">
              {market.experiments.map((experiment, index) => (
                <article key={experiment.title} className="flex flex-col border border-sand-deep bg-white p-5 shadow-tile">
                  <p className="font-hand text-lg text-scribble">Experiment {index + 1}</p>
                  <h4 className="font-display text-lg leading-snug font-bold">{experiment.title}</h4>
                  <dl className="mt-3 space-y-2 text-sm">
                    <Row term="Test">{experiment.what}</Row>
                    <Row term="Why">{experiment.why}</Row>
                    <Row term="Who">{experiment.who}</Row>
                    <Row term="How">{experiment.how}</Row>
                    <Row term="Success">{experiment.metric}</Row>
                  </dl>
                  <p className="mt-auto pt-3 text-xs text-muted">Based on: {experiment.supports.join(" · ")}</p>
                </article>
              ))}
            </div>
          ) : (
            <Empty text="This research didn’t support a specific experiment yet. Start from your strongest opportunity instead." />
          )}
          {restricted.experiments > 0 && <Upsell analysisId={analysisId} text={`${restricted.experiments} more ${restricted.experiments === 1 ? "experiment" : "experiments"} built from this research.`} compact />}
        </section>
      )}

      {/* Website-only fallback, clearly labelled */}
      {!result && (fallback.segments.length > 0 || fallback.experiments.length > 0) && (
        <section className="border-t border-sand-deep pt-6">
          <SectionHead title="Hypotheses from your website" note="Not market research: what your own pages suggest testing" />
          <div className="grid gap-6 lg:grid-cols-2">
            <ul className="space-y-4">
              {fallback.segments.slice(0, 2).map((item) => (
                <li key={item.useCase} className="text-sm"><strong>{item.audience}: {item.useCase}</strong><p className="mt-1 text-muted">{item.why}</p><p className="mt-1 text-scribble">Validate: {item.howToValidate}</p></li>
              ))}
            </ul>
            <ul className="space-y-4">
              {fallback.experiments.slice(0, 2).map((item) => (
                <li key={item.hypothesis} className="text-sm"><strong>{item.change}</strong><p className="mt-1 text-muted">Hypothesis: {item.hypothesis}</p><p className="mt-1 text-scribble">Test: {item.howToTest}</p></li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {market?.limitations.length ? <p className="text-xs text-muted">Limits of this analysis: {market.limitations.join(" ")}</p> : null}
    </div>
  );
}

function CompetitorTable({ competitors, restricted }: { competitors: Competitor[]; restricted: boolean }) {
  return (
    <div className="overflow-hidden border border-sand-deep bg-white shadow-tile">
      <table className="w-full text-left text-sm">
        <thead className="hidden border-b border-sand-deep bg-sand/40 text-xs tracking-wider text-muted uppercase md:table-header-group">
          <tr>
            <th className="px-4 py-3 font-semibold">Product</th>
            <th className="px-4 py-3 font-semibold">Positioning and audience</th>
            <th className="px-4 py-3 font-semibold">Stated capabilities</th>
            <th className="px-4 py-3 font-semibold">Published pricing</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sand-deep">
          {competitors.map((competitor) => {
            const profile = competitor.profile;
            return (
              <tr key={competitor.name} className="grid gap-2 p-4 align-top md:table-row md:p-0">
                <td className="md:w-44 md:px-4 md:py-4">
                  <p className="font-display text-base font-bold">{competitor.name}</p>
                  <p className="text-xs text-muted">{KIND_LABEL[competitor.kind]}{competitor.basis === "founder" ? " · named by you" : ""}</p>
                  {competitor.url && (
                    <a href={competitor.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold underline decoration-sun decoration-2 underline-offset-4">
                      {competitor.domain} <ArrowUpRight aria-hidden="true" className="size-3" />
                    </a>
                  )}
                </td>
                <td className="md:px-4 md:py-4">
                  <p>{competitor.positioning ?? "Positioning not verified."}</p>
                  {profile?.audience && <p className="mt-1 text-xs text-muted">For: “{profile.audience.text}”</p>}
                  {profile?.sharedCapabilities.length ? <p className="mt-1 text-xs text-scribble">Overlaps with you: {profile.sharedCapabilities.join("; ")}</p> : competitor.overlap.length ? <p className="mt-1 text-xs text-muted">Shared terms: {competitor.overlap.slice(0, 5).join(", ")}</p> : null}
                </td>
                <td className="md:w-64 md:px-4 md:py-4">
                  {restricted ? <Locked /> : profile?.capabilities.length ? (
                    <ul className="flex flex-wrap gap-1.5">
                      {profile.capabilities.map((capability) => (
                        <li key={capability.name}>
                          <a href={capability.quote.url} target="_blank" rel="noopener noreferrer" title={`“${capability.quote.text}”`} className="inline-block rounded-full border border-sand-deep px-2 py-0.5 text-xs hover:border-ink/40">{capability.name}</a>
                        </li>
                      ))}
                    </ul>
                  ) : <span className="text-xs text-muted">{profile ? "Not stated clearly on the pages read" : "Not checked"}</span>}
                </td>
                <td className="md:w-56 md:px-4 md:py-4">
                  {restricted ? <Locked /> : profile ? (
                    profile.pricing.model === "not_published" ? (
                      <span className="text-xs text-muted">Not published on the pages read</span>
                    ) : (
                      <div>
                        <p className="font-semibold">{PRICING_MODEL_LABELS[profile.pricing.model]}</p>
                        {profile.pricing.summary && <p className="text-xs">{profile.pricing.summary}</p>}
                        {profile.pricing.quote && (
                          <a href={profile.pricing.quote.url} target="_blank" rel="noopener noreferrer" className="mt-1 block text-xs text-muted underline-offset-4 hover:underline">“{profile.pricing.quote.text}” ↗</a>
                        )}
                      </div>
                    )
                  ) : <span className="text-xs text-muted">Not checked</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PricingComparison({ competitors, ownPricing, productName }: { competitors: Competitor[]; ownPricing: string | null; productName: string }) {
  const priced = competitors.filter((item) => item.profile && item.profile.pricing.model !== "not_published");
  const models = new Map<string, number>();
  for (const item of priced) models.set(PRICING_MODEL_LABELS[item.profile!.pricing.model], (models.get(PRICING_MODEL_LABELS[item.profile!.pricing.model]) ?? 0) + 1);
  return (
    <section>
      <SectionHead title="How the market charges" note={`${priced.length} of ${competitors.length} competitors publish pricing on the pages read`} />
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="border-l-4 border-sun bg-white p-5 shadow-tile">
          <p className="text-xs font-bold tracking-wider text-scribble uppercase">{productName}</p>
          <p className="mt-2 text-sm">{ownPricing ?? "Your pages didn’t state pricing. Buyers comparing alternatives will see theirs first."}</p>
        </div>
        <div className="bg-white p-5 shadow-tile">
          {priced.length ? (
            <ul className="space-y-1.5 text-sm">
              {[...models.entries()].map(([model, count]) => <li key={model}><strong>{model}</strong> <span className="text-muted">· {count} {count === 1 ? "competitor" : "competitors"}</span></li>)}
            </ul>
          ) : <p className="text-sm text-muted">No competitor published a price on the pages read. That isn’t proof they don’t charge; their pricing may sit behind sign-up or in docs.</p>}
        </div>
      </div>
    </section>
  );
}

function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-display text-2xl font-bold tracking-tight">{title}</h3>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-bold tracking-wider text-muted uppercase">{term}</dt>
      <dd className="mt-0.5 leading-relaxed">{children}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-sand-deep bg-white/60 p-5 text-sm text-muted">{text}</p>;
}

function Locked() {
  return <span className="inline-flex items-center gap-1 text-xs text-muted"><Lock aria-hidden="true" className="size-3" /> Founder Pass</span>;
}

function Upsell({ analysisId, text, compact = false }: { analysisId: string; text: string; compact?: boolean }) {
  if (compact) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <Lock aria-hidden="true" className="size-3.5" />
        <span>{text}</span>
        <UpgradeButton analysisId={analysisId} label="Unlock with Founder Pass" tone="link" />
      </div>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sun-soft/70 p-4 text-sm">
      <p>{text}</p>
      <UpgradeButton analysisId={analysisId} label="Unlock · $19" />
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}
