import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { DeleteAccount, SignOutButton } from "@/components/auth/account-actions";
import { accountsEnabled, currentUser } from "@/lib/server/auth";
import { requireAccountOwner, isSignedIn } from "@/lib/server/http";
import { entitlement, FOUNDER_REFRESHES, listWorkspaces, workspaceLimit } from "@/lib/server/product-store";

export const metadata: Metadata = { title: "Account · FirstFold", robots: { index: false } };

export default function AccountPage() {
  return (
    <div className="min-h-dvh bg-cream">
      <header className="border-b border-sand-deep/70 bg-white">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="-m-1 rounded-lg p-1" aria-label="FirstFold home"><Logo /></Link>
          <Link href="/workspaces" className="text-sm font-semibold underline decoration-sun decoration-2 underline-offset-4">Workspaces</Link>
        </div>
      </header>
      <main id="main" className="page-container max-w-3xl py-10 sm:py-14">
        <Suspense fallback={<p className="text-sm text-muted">Loading your account…</p>}>
          <Account />
        </Suspense>
      </main>
    </div>
  );
}

async function Account() {
  if (!(await isSignedIn())) redirect("/signin?next=/account");
  const owner = await requireAccountOwner();
  const user = accountsEnabled() ? await currentUser() : null;
  const [access, workspaces] = await Promise.all([entitlement(owner), listWorkspaces(owner)]);
  const limit = workspaceLimit(access.founderPass);
  const used = workspaces.filter((item) => item.live).length;

  return (
    <div className="space-y-6">
      <div>
        <p className="font-hand text-xl text-scribble">Your FirstFold</p>
        <h1 className="font-display text-3xl font-bold tracking-tight">Account</h1>
        {user?.email && <p className="mt-1 text-sm text-muted">Signed in as {user.email}</p>}
      </div>

      <section className="rounded-2xl border border-sand-deep bg-white p-5 shadow-tile">
        <h2 className="font-display text-xl font-bold">Plan</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div><dt className="text-xs text-muted">Plan</dt><dd className="font-display text-lg font-bold">{access.founderPass ? "Founder Pass" : "Explorer"}</dd></div>
          <div><dt className="text-xs text-muted">Workspaces</dt><dd className="font-display text-lg font-bold tabular-nums">{Math.min(used, limit)} of {limit}</dd></div>
          <div><dt className="text-xs text-muted">Refreshes</dt><dd className="font-display text-lg font-bold tabular-nums">{access.founderPass ? `${access.refreshesRemaining} left` : "—"}</dd></div>
        </dl>
        <p className="mt-4 text-sm text-muted">
          {access.founderPass
            ? `Each workspace includes one research run. Refreshes come from one shared pool (Founder Pass adds ${FOUNDER_REFRESHES}), at most one per workspace every 24 hours.`
            : "Explorer includes one workspace, one research run, three qualified prospects and three saved prospects."}
        </p>
        {access.legacyCreditsConverted > 0 && (
          <p className="mt-2 text-sm">Your {access.legacyCreditsConverted} earlier research {access.legacyCreditsConverted === 1 ? "credit was" : "credits were"} converted one-for-one into refreshes, and are included above.</p>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-sand-deep bg-white p-5 shadow-tile">
        <h2 className="font-display text-xl font-bold">Your data</h2>
        <p className="text-sm text-muted">
          See the <Link href="/privacy" className="underline underline-offset-2">Privacy Policy</Link> for what we store and why. Deleting your account removes your workspaces, research and tracker straight away.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {accountsEnabled() && <SignOutButton />}
        </div>
        {accountsEnabled() && <DeleteAccount />}
      </section>
    </div>
  );
}
