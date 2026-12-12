import { LogoMark } from "@/components/brand/logo";

const pulse = "animate-pulse motion-reduce:animate-none";

/** The page area while a workspace page streams in. Same geometry as the real header. */
export function WorkspacePageSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading…
      </p>
      <div aria-hidden="true" className="border-b border-sand-deep/70">
        <div className="workspace-container flex items-center gap-4 py-6 sm:py-7">
          <div className={`hidden size-12 shrink-0 rounded-[0.9rem] bg-sand sm:block ${pulse}`} />
          <div className="flex flex-col gap-2">
            <div className={`h-8 w-56 rounded-lg bg-sand ${pulse}`} />
            <div className={`h-4 w-72 max-w-full rounded-full bg-sand/70 ${pulse}`} />
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="workspace-container grid gap-8 py-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className={`aspect-[16/10] rounded-[1.25rem] bg-white shadow-tile ${pulse}`} />
        <div className="flex flex-col gap-3">
          <div className={`h-4 w-28 rounded-full bg-sand ${pulse}`} />
          <div className={`h-9 w-4/5 rounded-lg bg-sand ${pulse}`} />
          <div className={`h-4 w-full rounded-full bg-sand/70 ${pulse}`} />
          <div className={`h-4 w-2/3 rounded-full bg-sand/70 ${pulse}`} />
          <div className={`mt-4 h-24 rounded-2xl bg-sun-soft/60 ${pulse}`} />
        </div>
      </div>
    </div>
  );
}

/** The whole workspace before the analysis has been read (direct visits only). */
export function WorkspaceSkeleton() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <div aria-hidden="true" className="hidden h-dvh flex-col gap-3 border-r border-sand-deep/70 bg-sand/35 px-3 lg:flex">
        <div className="flex h-16 items-center px-2">
          <LogoMark className="-rotate-6" />
        </div>
        <div className={`mx-2.5 mb-3 h-10 rounded-xl bg-sand ${pulse}`} />
        {[0, 1, 2, 3, 4].map((item) => (
          <div key={item} className={`h-11 rounded-xl bg-sand/60 ${pulse}`} />
        ))}
      </div>
      <div className="min-w-0">
        <div aria-hidden="true" className="flex h-14 items-center border-b border-sand-deep/70 px-4 lg:hidden">
          <LogoMark className="size-7 -rotate-6" />
        </div>
        <WorkspacePageSkeleton />
      </div>
    </div>
  );
}
