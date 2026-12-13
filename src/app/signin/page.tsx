import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { accountsEnabled, currentUser, safeNext } from "@/lib/server/auth";

export const metadata: Metadata = { title: "Sign in · FirstFold", robots: { index: false } };

const ERRORS: Record<string, string> = {
  rate_limited: "Too many sign-in attempts from this network. Wait a few minutes and try again.",
  unavailable: "Google sign-in isn’t available right now. Try the email code instead.",
  oauth: "That sign-in link didn’t work. It may have expired or been opened in a different browser. Please start again.",
  cancelled: "Google sign-in was cancelled.",
};

export default function SignInPage({ searchParams }: PageProps<"/signin">) {
  return (
    <div className="flex min-h-dvh flex-col bg-cream">
      <header className="border-b border-sand-deep/70">
        <div className="page-container flex h-16 items-center">
          <Link href="/" className="-m-1 rounded-lg p-1" aria-label="FirstFold home"><Logo /></Link>
        </div>
      </header>
      <main id="main" className="page-container flex flex-1 items-start justify-center py-12 sm:py-20">
        <Suspense fallback={<div className="h-96 w-full max-w-md" />}>
          <SignInCard searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function SignInCard({ searchParams }: Pick<PageProps<"/signin">, "searchParams">) {
  const query = await searchParams;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (await currentUser()) redirect(next);
  const error = typeof query.error === "string" ? ERRORS[query.error] ?? ERRORS.oauth : null;
  const enabled = accountsEnabled();

  return (
    <div className="w-full max-w-md">
      <p className="font-hand text-xl text-scribble">Welcome to FirstFold</p>
      <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Sign in to find your customers</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        No password. Research, market intelligence and your prospect tracker live in your account. Anything you started in this browser moves into it when you sign in.
      </p>
      <div className="mt-7 space-y-5 rounded-2xl border border-sand-deep bg-white p-6 shadow-tile">
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {enabled ? (
          <>
            <a href={`/auth/google?next=${encodeURIComponent(next)}`} className="flex min-h-11 w-full items-center justify-center gap-3 rounded-full border-2 border-ink bg-white px-5 text-sm font-bold hover:bg-sand">
              <GoogleMark />
              Continue with Google
            </a>
            <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-sand-deep" />or<span className="h-px flex-1 bg-sand-deep" />
            </div>
            <EmailCodeForm next={next} />
          </>
        ) : (
          <p className="text-sm text-muted">Accounts aren’t configured on this deployment.</p>
        )}
      </div>
      <p className="mt-5 text-xs leading-relaxed text-muted">
        By signing in you agree to the <Link href="/terms" className="underline underline-offset-2">Terms of Service</Link> and acknowledge the <Link href="/privacy" className="underline underline-offset-2">Privacy Policy</Link>.
      </p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
    </svg>
  );
}
