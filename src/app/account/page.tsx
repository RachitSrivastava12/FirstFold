import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@supabase/supabase-js";
import { Logo } from "@/components/brand/logo";
import { AccountAccess } from "@/components/workspace/account-access";
import { currentOwnerHash } from "@/lib/server/http";
import { getSupabaseConfig } from "@/lib/server/env";
import { entitlement } from "@/lib/server/product-store";

export default function AccountPage() { return <Suspense fallback={<p className="page-container py-12">Loading your workspaces…</p>}><AccountContent/></Suspense>; }

async function AccountContent() {
  const owner = await currentOwnerHash();
  const config = getSupabaseConfig();
  const access = owner ? await entitlement(owner) : null;
  const rows = owner && config ? (await createClient(config.url, config.secretKey, { auth: { persistSession: false } }).from("analyses").select("id,domain,created_at").eq("owner_hash", owner).order("created_at", { ascending: false }).limit(20)).data ?? [] : [];
  return <div className="min-h-dvh bg-cream"><header className="border-b border-sand-deep bg-white p-5"><Link href="/"><Logo/></Link></header><main className="page-container max-w-3xl space-y-6 py-12"><div><p className="font-hand text-xl text-scribble">Your FirstFold</p><h1 className="font-display text-3xl font-bold">Access your workspaces</h1><p className="mt-2 text-sm text-muted">{access?.founderPass ? `Founder Pass active · ${access.credits} research credits remain.` : access?.freeResearchUsed ? "Explorer · free research run used." : "Explorer · one free research run available."}</p></div><AccountAccess/>{rows.length > 0 && <section className="rounded-xl border border-sand-deep bg-white p-5"><h2 className="font-display text-xl font-bold">Your analyses</h2><ul className="mt-3 space-y-2">{rows.map((row) => <li key={row.id}><Link className="text-sm font-semibold underline" href={`/analyse/${row.id}/overview`}>{row.domain} →</Link></li>)}</ul></section>}{!rows.length && <p className="text-sm text-muted">After verifying your email, linked analyses appear here. New here? <Link href="/#start" className="underline">Analyse a website</Link>.</p>}</main></div>;
}
