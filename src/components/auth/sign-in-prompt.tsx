import Link from "next/link";
import { LogIn } from "lucide-react";

/** Shown wherever research, intelligence or the tracker needs an account. */
export function SignInPrompt({ next, title = "Sign in to continue", body }: { next: string; title?: string; body: string }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sand-deep bg-white p-5 shadow-tile">
      <div className="max-w-xl">
        <h2 className="font-display text-xl font-bold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
      </div>
      <Link href={`/signin?next=${encodeURIComponent(next)}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-cream hover:bg-ink/85">
        <LogIn aria-hidden="true" className="size-4" />
        Sign in
      </Link>
    </section>
  );
}
