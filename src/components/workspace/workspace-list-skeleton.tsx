const pulse = "animate-pulse motion-reduce:animate-none";

/** The workspaces list while it loads: same geometry as the real page. */
export function WorkspaceListSkeleton() {
  return (
    <div aria-busy="true" className="space-y-7">
      <p className="sr-only" role="status">Loading your workspaces…</p>
      <div aria-hidden="true" className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-deep pb-5">
        <div className="space-y-2">
          <div className={`h-5 w-28 rounded-full bg-sand ${pulse}`} />
          <div className={`h-8 w-48 rounded-lg bg-sand ${pulse}`} />
          <div className={`h-4 w-64 max-w-full rounded-full bg-sand/70 ${pulse}`} />
        </div>
        <div className={`h-11 w-44 rounded-full bg-sand ${pulse}`} />
      </div>
      <ul aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
        {[0, 1].map((key) => (
          <li key={key} className="rounded-2xl border border-sand-deep bg-white p-5 shadow-tile">
            <div className="flex items-start gap-3">
              <div className={`size-10 shrink-0 rounded-xl bg-sand ${pulse}`} />
              <div className="flex-1 space-y-2">
                <div className={`h-6 w-40 max-w-full rounded-lg bg-sand ${pulse}`} />
                <div className={`h-3 w-32 rounded-full bg-sand/70 ${pulse}`} />
              </div>
            </div>
            <div className={`mt-5 h-4 w-48 max-w-full rounded-full bg-sand/70 ${pulse}`} />
            <div className={`mt-5 h-5 w-32 rounded-full bg-sand ${pulse}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
