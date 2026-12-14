import Link from "next/link";
import { ArrowUpRight, ChevronDown, Lock } from "lucide-react";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { ResearchDeeper } from "@/components/workspace/research-deeper";
import { researchDeeperState } from "@/lib/workspace/research-deeper-state";
import { PRICING_MODEL_LABELS, strategyBuyerModel, type Competitor, type ResearchStrategy } from "@/lib/intelligence/opportunities";
import type { OpportunityPayload } from "@/lib/server/opportunity-access";
import type { WebsiteHints } from "@/components/workspace/opportunities/opportunity-experience";
import { compareCapabilities, entryPrice, pricingPageRead } from "@/lib/workspace/market";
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

  const ours = result?.productSummary.capabilities ?? [];
  const priced = competitors.filter((item) => item.profile && item.profile.pricing.model !== "not_published").length;
  const repeated = market?.painPoints.filter((pain) => pain.frequency === "repeated").length ?? 0;

  return (
    <div className="workspace-container space-y-10 py-7 sm:py-9">
      <header className="space-y-4 border-b border-sand-deep pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl leading-tight font-bold tracking-tight">Your market at a glance</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {strategy ? <><strong className="text-ink">{strategyBuyerModel(strategy, live?.developerAudience)}</strong> · Buyer: {strategy.buyer}. </> : null}
              Facts are quoted from competitors’ own pages; anything inferred is marked as a hypothesis.
            </p>
          </div>
          {research && <ResearchDeeper analysisId={analysisId} state={researchDeeperState(payload)} page="intelligence" productName={hints.productName} />}
        </div>
        {result && (
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            <Stat label="Competitors verified" value={competitors.length} />
            <Stat label="Publish pricing" value={`${priced} of ${competitors.length}`} />
            <Stat label="Pain points" value={(market?.painPoints.length ?? 0) + restricted.painPoints} hint={repeated ? `${repeated} repeated` : undefined} />
            <Stat label="Experiments" value={(market?.experiments.length ?? 0) + restricted.experiments} />
          </dl>
        )}
        {result && <p className="text-xs text-muted">From one research run ({result.metrics.candidatesDiscovered} sources found, {result.metrics.assessed} read in full): a sample of public evidence, not a market survey.</p>}
      </header>

      {!research && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-ink p-6 text-cream">
          <div className="max-w-xl">
            <p className="font-display text-xl font-bold">No market research yet</p>
            <p className="mt-1 text-sm text-cream/70">Research checks competitors on their own sites, compares their published pricing and collects pain points people describe in public.</p>
          </div>
          <Link href={`/analyse/${analysisId}/opportunities`} className="inline-flex min-h-11 items-center rounded-full bg-sun px-5 text-sm font-bold text-ink">{entitlement.founderPass ? "Start included research" : "Start free research"} →</Link>
        </section>
      )}
      {running && (
        <p role="status" className="rounded-xl border border-sun bg-sun-soft/60 p-4 text-sm">
          Research is running. Competitors appear here as they’re verified; pain points and experiments arrive at the end. <Link href={`/analyse/${analysisId}/opportunities`} className="font-semibold underline">See progress →</Link>
        </p>
      )}

      {/* Experiments first: what to do */}
      {result && (
        <section>
          <SectionHead title="What to test next" note="Each one cites the research behind it" />
          {market?.experiments.length ? (
            <div className="grid gap-4 lg:grid-cols-3">
              {market.experiments.map((experiment) => (
                <article key={experiment.title} className="flex flex-col border border-sand-deep bg-white p-5 shadow-tile">
                  <h4 className="font-display text-lg leading-snug font-bold">{experiment.title}</h4>
                  <dl className="mt-3 space-y-2 text-sm">
                    <Row term="Test">{experiment.what}</Row>
                    <Row term="Who to approach">{experiment.who}</Row>
                    <Row term="Success looks like">{experiment.metric}</Row>
                  </dl>
                  <details className="group mt-3 text-sm">
                    <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 font-semibold text-muted hover:text-ink">
                      <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" /> Why, and how to run it
                    </summary>
                    <dl className="mt-2 space-y-2">
                      <Row term="Why">{experiment.why}</Row>
                      <Row term="How">{experiment.how}</Row>
                      <Row term="Based on">{experiment.supports.join(" · ")}</Row>
                    </dl>
                  </details>
                </article>
              ))}
            </div>
          ) : (
            <Empty text="This research didn’t support a specific experiment yet. Start from your strongest lead in Opportunities instead." />
          )}
          {restricted.experiments > 0 && <Upsell analysisId={analysisId} text={`${restricted.experiments} more ${restricted.experiments === 1 ? "experiment" : "experiments"} built from this research.`} compact />}
        </section>
      )}

      {/* Competitors */}
      {(research || competitors.length > 0) && (
        <section>
          <SectionHead title="Competitors" note={competitors.length ? "Verified on their own websites" : undefined} />
          {competitors.length ? (
            <ul className="grid gap-4 md:grid-cols-2">
              {competitors.map((competitor) => <CompetitorCard key={competitor.name} competitor={competitor} ours={ours} restricted={restricted.competitorDetails} productName={hints.productName} />)}
            </ul>
          ) : (
            <Empty text={running ? "Checking suggested competitors against their own websites…" : "No competitor could be confirmed on its own website in this run. Name the alternatives you lose deals to in Opportunities, and the next run will check them."} />
          )}
          {substitutes.length > 0 && <p className="mt-3 text-xs text-muted"><strong>Other ways people do this today (hypotheses, not verified):</strong> {substitutes.join(" · ")}</p>}
          {restricted.competitorDetails && !entitlement.founderPass && (
            <Upsell analysisId={analysisId} text="Founder Pass shows each competitor’s stated capabilities and published pricing, quoted from their own pages." />
          )}
        </section>
      )}

      {/* Pricing */}
      {competitors.some((item) => item.profile) && (entitlement.founderPass || !restricted.competitorDetails) && (
        <PricingComparison competitors={competitors} ownPricing={ownPricing} productName={hints.productName} />
      )}

      {/* Pain points */}
      {result && (
        <section>
          <SectionHead title="What buyers struggle with" note="In their own words, verified on the page" />
          {market?.painPoints.length ? (
            <ol className="divide-y divide-sand-deep border border-sand-deep bg-white shadow-tile">
              {market.painPoints.map((pain) => (
                <li key={pain.problem} className="p-5">
                  <p className="font-display text-lg leading-snug font-bold">{pain.problem}</p>
                  <p className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span className={cn("rounded-full px-2.5 py-1 font-bold", pain.frequency === "repeated" ? "bg-sun-soft" : "border border-sand-deep")}>
                      {pain.frequency === "repeated" ? `Repeated · ${pain.independentSources} sources` : "One source so far"}
                    </span>
                    <span className="rounded-full border border-sand-deep px-2.5 py-1 text-muted">
                      {pain.addressed === "direct" ? `${hints.productName} addresses it` : pain.addressed === "partial" ? `${hints.productName} addresses part of it` : "Fit unclear"}
                    </span>
                  </p>
                  <details className="group mt-2 text-sm">
                    <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 font-semibold text-muted hover:text-ink">
                      <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" /> {pain.evidence.length === 1 ? "See the source" : `See ${pain.evidence.length} sources`}
                    </summary>
                    {pain.note && <p className="mt-1 text-muted">{pain.note}</p>}
                    <ul className="mt-2 space-y-2">
                      {pain.evidence.map((evidence) => (
                        <li key={evidence.url + evidence.excerpt} className="border-l-2 border-sun pl-3 text-muted">
                          “{evidence.excerpt}”
                          <a href={evidence.url} target="_blank" rel="noopener noreferrer" className="mt-0.5 flex items-center gap-1 text-xs underline-offset-4 hover:underline">
                            {hostOf(evidence.url)}{evidence.publishedAt ? ` · ${new Date(evidence.publishedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })}` : ""} <ArrowUpRight aria-hidden="true" className="size-3" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          ) : (
            <Empty text="No public discussion met the evidence bar in this run. That doesn’t mean nobody has the problem: it may be discussed in private channels, or in different words." />
          )}
          {restricted.painPoints > 0 && <Upsell analysisId={analysisId} text={`${restricted.painPoints} more ${restricted.painPoints === 1 ? "pain point" : "pain points"} from this research, with their sources.`} compact />}
        </section>
      )}

      {/* Market gaps */}
      {result && (entitlement.founderPass ? (
        <section>
          <SectionHead title="Possible gaps" note="To test, not confirmed opportunities" />
          {market?.gaps.length ? (
            <ul className="space-y-3">
              {market.gaps.map((gap) => (
                <li key={gap.observation} className="flex flex-col gap-2 border-l-4 border-sun bg-white p-4 text-sm shadow-tile sm:flex-row sm:items-start sm:gap-4">
                  <span className={cn("w-fit shrink-0 rounded-full px-2.5 py-1 text-xs font-bold", gap.basis === "evidence" ? "bg-leaf-soft text-ink" : "border border-sand-deep text-muted")}>{gap.basis === "evidence" ? "Backed by evidence" : "Hypothesis"}</span>
                  <div>
                    <p className="leading-relaxed">{gap.observation}</p>
                    {gap.supports.length > 0 && <p className="mt-1 text-xs text-muted">Based on: {gap.supports.join(" · ")}</p>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="No gap was supported strongly enough to state. A competitor page not mentioning something isn’t evidence that it’s missing." />
          )}
        </section>
      ) : restricted.gaps > 0 ? (
        <section>
          <SectionHead title="Possible gaps" />
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-sand-deep bg-white/70 p-5">
            <p className="flex items-center gap-2 text-sm"><Lock aria-hidden="true" className="size-4" /> {restricted.gaps} possible {restricted.gaps === 1 ? "gap" : "gaps"} from this research, each marked as evidence or hypothesis.</p>
            <UpgradeButton analysisId={analysisId} label="Unlock market gaps · $19" />
          </div>
        </section>
      ) : null)}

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

function CompetitorCard({ competitor, ours, restricted, productName }: { competitor: Competitor; ours: string[]; restricted: boolean; productName: string }) {
  const profile = competitor.profile;
  const { shared, theirs } = compareCapabilities(competitor, ours);
  const price = entryPrice(profile?.pricing.summary ?? null);
  const pricingPage = profile ? pricingPageRead(competitor) : null;
  return (
    <li className="flex flex-col border border-sand-deep bg-white p-5 shadow-tile">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg font-bold">{competitor.name}</p>
          <p className="text-xs text-muted">{KIND_LABEL[competitor.kind]} alternative{competitor.basis === "founder" ? " · named by you" : ""}</p>
        </div>
        {competitor.url && (
          <a href={competitor.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 shrink-0 items-center gap-1 text-xs font-semibold underline decoration-sun decoration-2 underline-offset-4">
            {competitor.domain} <ArrowUpRight aria-hidden="true" className="size-3" /><span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>
      {competitor.positioning && <p className="mt-2 line-clamp-2 text-sm text-muted">“{competitor.positioning}”</p>}
      {restricted ? (
        <p className="mt-3"><Locked /></p>
      ) : (
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-semibold">Price:</dt>
            <dd>
              {!profile ? <span className="text-muted">Not checked</span> : profile.pricing.model === "not_published" ? (
                <span className="text-muted">No price found on the pages we read{pricingPage ? <> · <a href={pricingPage} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">check their pricing page ↗</a></> : null}</span>
              ) : (
                <span>{price.from ? `From ${price.from}` : PRICING_MODEL_LABELS[profile.pricing.model]}{price.freeTier ? " · free tier" : ""}</span>
              )}
            </dd>
          </div>
          {shared.length > 0 && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-semibold">Also offers:</dt>
              <dd className="text-muted">{shared.map((item) => item.name).join(", ")}</dd>
            </div>
          )}
          {theirs.length > 0 && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-semibold">Their emphasis:</dt>
              <dd className="text-muted">{theirs.map((item) => item.name).join(", ")}</dd>
            </div>
          )}
          {profile && !profile.capabilities.length && <p className="text-xs text-muted">Their pages didn’t state capabilities clearly enough to compare with {productName}.</p>}
        </dl>
      )}
      {!restricted && profile && (profile.capabilities.length > 0 || profile.pricing.quote || profile.audience) && (
        <details className="group mt-3 text-sm">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 font-semibold text-muted hover:text-ink">
            <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" /> Quotes from their pages
          </summary>
          <ul className="mt-2 space-y-1.5 text-xs text-muted">
            {profile.audience && <li>For: “{profile.audience.text}”</li>}
            {profile.pricing.quote && <li>Pricing: <a href={profile.pricing.quote.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">“{profile.pricing.quote.text}” ↗</a>{profile.pricing.summary ? ` (${profile.pricing.summary})` : ""}</li>}
            {profile.capabilities.map((capability) => <li key={capability.name}>{capability.name}: <a href={capability.quote.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">“{capability.quote.text}” ↗</a></li>)}
          </ul>
        </details>
      )}
    </li>
  );
}

function PricingComparison({ competitors, ownPricing, productName }: { competitors: Competitor[]; ownPricing: string | null; productName: string }) {
  const rows = competitors.filter((item) => item.profile);
  const priced = rows.filter((item) => item.profile!.pricing.model !== "not_published");
  return (
    <section>
      <SectionHead title="How the market charges" note={`${priced.length} of ${rows.length} publish prices on the pages read`} />
      <div className="overflow-x-auto border border-sand-deep bg-white shadow-tile">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="border-b border-sand-deep bg-sand/40 text-xs tracking-wider text-muted uppercase">
            <tr><th scope="col" className="px-4 py-2.5 font-semibold">Product</th><th scope="col" className="px-4 py-2.5 font-semibold">Model</th><th scope="col" className="px-4 py-2.5 font-semibold">Starts at</th><th scope="col" className="px-4 py-2.5 font-semibold">Free tier</th></tr>
          </thead>
          <tbody className="divide-y divide-sand-deep">
            <tr className="bg-sun-soft/40">
              <th scope="row" className="px-4 py-3 font-bold">{productName} <span className="font-normal text-muted">(you)</span></th>
              <td colSpan={3} className="px-4 py-3 text-muted">{ownPricing ?? "Your pages don’t state pricing. Buyers comparing alternatives will see theirs first."}</td>
            </tr>
            {rows.map((item) => {
              const profile = item.profile!;
              const published = profile.pricing.model !== "not_published";
              const price = entryPrice(profile.pricing.summary);
              return (
                <tr key={item.name}>
                  <th scope="row" className="px-4 py-3 font-semibold">{item.name}</th>
                  <td className="px-4 py-3">{published ? PRICING_MODEL_LABELS[profile.pricing.model] : <span className="text-muted">Not found</span>}</td>
                  <td className="px-4 py-3 tabular-nums">{published ? price.from ?? "See quote" : "—"}</td>
                  <td className="px-4 py-3">{published ? (price.freeTier ? "Yes" : "Not stated") : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">“Not found” means we couldn’t read a price on their pages (it may load in the app or sit behind a sales form), not that they have no pricing or are free.</p>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-xs text-muted">{label}{hint ? ` · ${hint}` : ""}</dt>
      <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
    </div>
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
