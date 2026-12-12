import Link from "next/link";
import { Suspense } from "react";
import { WorkspacePageSkeleton } from "@/components/workspace/workspace-skeletons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { UpgradeButton } from "@/components/workspace/upgrade-button";
import { PaymentStatus } from "@/components/workspace/payment-status";
import { AccountAccess } from "@/components/workspace/account-access";
import { requireWorkspace } from "@/lib/server/workspace";
import { currentOwnerHash } from "@/lib/server/http";
import { entitlement } from "@/lib/server/product-store";
import { getStore } from "@/lib/server/store";
import { toOpportunityView } from "@/lib/server/opportunities/pipeline";

export default function Page({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  return <Suspense fallback={<WorkspacePageSkeleton />}><Content params={params} searchParams={searchParams} /></Suspense>;
}

async function Content({ params, searchParams }: PageProps<"/analyse/[id]/overview">) {
  const snapshot = await requireWorkspace(params);
  if (!snapshot) return null;
  const owner = await currentOwnerHash();
  const paid = owner ? await entitlement(owner) : null;
  const run = await getStore().getResearch(snapshot.id, "opportunities");
  const first = run ? toOpportunityView(run).result?.opportunities[0] : null;
  const name = snapshot.profile?.productName.value ?? snapshot.domain;
  const value = snapshot.profile?.valueProposition.value ?? snapshot.profile?.description.value;
  const customer = snapshot.customers?.segments[0];
  const fix = snapshot.website?.fixes[0];
  const checkout = (await searchParams).checkout;
  return <><WorkspaceHeader slug="overview" websiteUrl={snapshot.normalizedUrl} domain={snapshot.domain}/><div className="workspace-container space-y-6 py-8">{checkout === "success" && !paid?.founderPass && <PaymentStatus analysisId={snapshot.id}/>}<section className="rounded-[1.75rem] bg-ink p-7 text-cream sm:p-9"><p className="font-hand text-xl text-sun">Your first fold</p><h2 className="mt-2 max-w-3xl font-display text-3xl font-bold sm:text-4xl">Here’s what {name} could do next.</h2><p className="mt-4 max-w-2xl text-sm leading-relaxed text-cream/80">{value ?? "We could not verify a clear product promise from the pages read. Start with the website review."}</p></section><div className="grid gap-4 md:grid-cols-2"><Summary title="Likely customer" text={customer ? `${customer.name}: ${customer.whyTheyFit}` : "No customer segment verified yet."} href={`/analyse/${snapshot.id}/opportunities`} action="Explore opportunities"/><Summary title="Top website improvement" text={fix ? `${fix.title} — ${fix.suggestion}` : "Review your first impression and page messaging."} href={`/analyse/${snapshot.id}/website`} action="Open website review"/><Summary title="Current opportunity" text={first ? `${first.subject.name}: ${first.summary}` : "Run opportunity research to find a verified workflow or demand signal."} href={`/analyse/${snapshot.id}/opportunities`} action="Find opportunities"/><Summary title="Your next action" text={first?.action.summary ?? (fix ? `Try the first website improvement: ${fix.suggestion}` : "Check your website review, then research customer opportunities.")} href={`/analyse/${snapshot.id}/${first ? "opportunities" : "website"}`} action="Take the next step"/></div>{!paid?.founderPass && <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sand-deep bg-sun-soft p-6"><div><h3 className="font-display text-xl font-bold">Keep going with Founder Pass</h3><p className="mt-1 text-sm text-muted">$19 once · full opportunities, market intelligence, tracker, export and five research credits.</p></div><UpgradeButton analysisId={snapshot.id}/></div>}{paid?.founderPass && <AccountAccess/>}</div></>;
}

function Summary({ title, text, href, action }: { title: string; text: string; href: string; action: string }) { return <article className="flex flex-col rounded-[1.3rem] border border-sand-deep bg-white p-6 shadow-tile"><p className="font-mono text-xs uppercase tracking-wider text-scribble">{title}</p><p className="mt-3 flex-1 text-sm leading-relaxed">{text}</p><Link href={href} className="mt-5 text-sm font-bold underline decoration-sun decoration-2 underline-offset-4">{action} →</Link></article>; }
