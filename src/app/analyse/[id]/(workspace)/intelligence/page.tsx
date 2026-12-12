import Link from "next/link";
import { Suspense } from "react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { requireWorkspace } from "@/lib/server/workspace";
import { currentOwnerHash } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { toOpportunityView } from "@/lib/server/opportunities/pipeline";

export default function Page({ params }: PageProps<"/analyse/[id]/intelligence">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/analyse/[id]/intelligence">["params"] }) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const owner = await currentOwnerHash();
  const paid = owner ? (await entitlement(owner)).founderPass : false;
  const run = await getStore().getResearch(snapshot.id, "opportunities");
  const research = run ? toOpportunityView(run).result : null;
  const profile = snapshot.profile;
  return <><WorkspaceHeader slug="intelligence" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain}/><div className="workspace-container space-y-6 py-8">
    {!paid ? <section className="rounded-2xl border border-sand-deep bg-white p-7"><h2 className="font-display text-2xl font-bold">Understand your alternatives</h2><p className="my-3 max-w-2xl text-sm text-muted">Founder Pass adds verified competitor positioning and practical market experiments to your research.</p><UpgradeButton analysisId={snapshot.id}/></section> : <>
      <section className="rounded-2xl border border-sand-deep bg-white p-6"><h2 className="font-display text-2xl font-bold">Competitors we could verify</h2><p className="mt-1 text-sm text-muted">Positioning comes from each company’s site. Pricing and market share are not inferred.</p>{research?.competitors.length ? <div className="mt-5 grid gap-3 md:grid-cols-2">{research.competitors.map((competitor) => <article key={competitor.name} className="rounded-xl border border-sand-deep p-4"><h3 className="font-bold">{competitor.name}</h3><p className="mt-1 text-xs text-muted">{competitor.kind} · {competitor.basis === "public" ? "verified on own site" : "named by founder"}</p><p className="mt-3 text-sm">{competitor.positioning ?? "Positioning not verified."}</p><p className="mt-2 text-xs text-muted">Overlap: {competitor.overlap.join(", ") || "not established"}</p><p className="mt-2 text-xs text-muted">Pricing: not checked in this research.</p>{competitor.url && <a href={competitor.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm underline">Visit source ↗</a>}</article>)}</div> : <p className="mt-4 text-sm text-muted">No competitor pages were verified yet. Run opportunity research, then compare their own positioning with yours.</p>}</section>
      <div className="grid gap-4 lg:grid-cols-2"><section className="rounded-2xl border border-sand-deep bg-white p-6"><h2 className="font-display text-xl font-bold">Segments to test</h2><p className="mt-1 text-xs text-muted">Strategic hypotheses from your website, not measured market demand.</p><ul className="mt-4 space-y-4">{profile?.underservedUseCases.slice(0,3).map((item) => <li key={item.useCase}><strong>{item.audience}: {item.useCase}</strong><p className="text-sm text-muted">{item.why}</p><p className="text-sm text-scribble">Check: {item.howToValidate}</p></li>)}</ul>{!profile?.underservedUseCases.length && <p className="mt-4 text-sm text-muted">No underserved segment stood out from the pages read.</p>}</section><section className="rounded-2xl border border-sand-deep bg-white p-6"><h2 className="font-display text-xl font-bold">Positioning experiments</h2><p className="mt-1 text-xs text-muted">Small tests to run, not promised advantages.</p><ul className="mt-4 space-y-4">{profile?.positioningExperiments.slice(0,3).map((item) => <li key={item.hypothesis}><strong>{item.change}</strong><p className="text-sm text-muted">Hypothesis: {item.hypothesis}</p><p className="text-sm text-scribble">Test: {item.howToTest}</p></li>)}</ul>{!profile?.positioningExperiments.length && <p className="mt-4 text-sm text-muted">Try two versions of your homepage promise and ask five target customers which is clearer.</p>}</section></div>
      <Link href={`/analyse/${snapshot.id}/opportunities`} className="inline-block text-sm font-bold underline decoration-sun decoration-2">Explore opportunities →</Link>
    </>}
  </div></>;
}
