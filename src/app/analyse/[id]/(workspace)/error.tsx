"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

/** Keep a missing schema or entitlement failure visible without granting access. */
export default function WorkspaceError({ reset }: { error: Error; reset: () => void }) {
  const { id } = useParams<{ id: string }>();
  return <div className="workspace-container py-12"><section role="alert" className="max-w-2xl rounded-2xl border border-sand-deep bg-white p-7 shadow-tile"><h1 className="font-display text-2xl font-bold">This workspace could not load.</h1><p className="mt-3 text-sm text-muted">Your saved analysis has not been removed. The workspace may need its database setup completed. Try again once the service is ready.</p><div className="mt-5 flex flex-wrap gap-4"><button type="button" className="rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-cream" onClick={reset}>Try again</button><Link href={`/analyse/${id}/website`} className="self-center text-sm font-bold underline">Open website review</Link></div></section></div>;
}
