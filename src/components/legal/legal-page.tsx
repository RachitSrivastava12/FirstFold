import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { contactEmail } from "@/lib/contact";

/** Shared frame for the public Privacy Policy and Terms of Service. */
export function LegalPage({ title, updated, intro, children }: { title: string; updated: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-cream">
      <header className="border-b border-sand-deep/70">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="-m-1 rounded-lg p-1" aria-label="FirstFold home"><Logo /></Link>
          <nav aria-label="Legal" className="flex gap-5 text-sm">
            <Link href="/privacy" className="text-muted hover:text-ink">Privacy</Link>
            <Link href="/terms" className="text-muted hover:text-ink">Terms</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="page-container max-w-3xl py-12 sm:py-16">
        <p className="font-hand text-xl text-scribble">FirstFold</p>
        <h1 className="font-display text-4xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated {updated}</p>
        <div className="mt-6 text-base leading-relaxed">{intro}</div>
        <div className="legal mt-10 space-y-10">{children}</div>
      </main>
    </div>
  );
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 border-t border-sand-deep pt-6">
      <h2 id={`${id}-title`} className="font-display text-2xl font-bold">{title}</h2>
      <div className="mt-3 space-y-3 text-[0.95rem] leading-relaxed [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">{children}</div>
    </section>
  );
}

/** The configured contact inbox, or a plain statement that none is published yet. */
export function ContactLine() {
  const email = contactEmail();
  return email ? (
    <a href={`mailto:${email}`} className="font-semibold underline underline-offset-2">{email}</a>
  ) : (
    <span>the contact address published on our homepage</span>
  );
}
