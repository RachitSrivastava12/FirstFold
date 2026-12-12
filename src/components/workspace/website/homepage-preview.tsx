"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { signedUrlExpiry } from "@/lib/workspace/format";
import { cn } from "@/lib/utils";

type Missing = "none" | "expired" | "failed";

const FALLBACK_CAPTION: Record<Missing, string> = {
  none: "We couldn't capture a screenshot. Above are the words we read on your homepage.",
  expired: "Screenshots are kept for 7 days, so this one has expired. Above are the words we read on your homepage.",
  failed: "The screenshot didn't load. Above are the words we read on your homepage.",
};

/** Why an image failed, decided when it fails (never during render, so no clock in render). */
function reasonFor(url: string): Missing {
  const expiry = signedUrlExpiry(url);
  return expiry && expiry.getTime() <= Date.now() ? "expired" : "failed";
}

/**
 * The homepage as Firecrawl captured it, inside a plain browser frame. If
 * there's no screenshot, or its link has expired or fails to load, the frame
 * shows `fallback` instead: the words we actually read, labelled as such,
 * never an imitation of the design.
 */
export function HomepagePreview({
  domain,
  screenshotUrl,
  caption,
  fallback,
}: {
  domain: string;
  screenshotUrl: string | null;
  caption: string;
  fallback: ReactNode;
}) {
  const [missing, setMissing] = useState<Missing | null>(screenshotUrl ? null : "none");
  const image = useRef<HTMLImageElement>(null);

  // An image that failed before hydration never fires onError for React.
  useEffect(() => {
    const element = image.current;
    if (element?.complete && element.naturalWidth === 0) {
      setMissing(reasonFor(element.src));
    }
  }, []);

  const showImage = missing === null && Boolean(screenshotUrl);

  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-[1.25rem] border border-ink/12 bg-white shadow-lift">
        <div className="flex h-9 items-center gap-3 border-b border-sand-deep/70 bg-cream px-3.5">
          <span aria-hidden="true" className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-coral/80" />
            <span className="size-2.5 rounded-full bg-sun" />
            <span className="size-2.5 rounded-full bg-leaf/80" />
          </span>
          <span className="min-w-0 flex-1 truncate rounded-md bg-white px-2.5 py-0.5 text-center font-mono text-[0.6875rem] text-muted">
            {domain}
          </span>
        </div>
        {showImage ? (
          // Signed, short-lived Firecrawl URL; next/image would re-host it through our server.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={image}
            src={screenshotUrl ?? undefined}
            alt={`Screenshot of the ${domain} homepage, top of the page`}
            width={1280}
            height={800}
            referrerPolicy="no-referrer"
            onError={(event) => setMissing(reasonFor(event.currentTarget.src))}
            className="block aspect-[16/10] w-full bg-sand/40 object-cover object-top"
          />
        ) : (
          <div className={cn("flex aspect-[16/10] w-full flex-col justify-center bg-cream/60 px-6 py-6 sm:px-10")}>
            {fallback}
          </div>
        )}
      </div>
      <figcaption className="mt-2.5 px-1 text-xs leading-relaxed text-muted">{showImage ? caption : FALLBACK_CAPTION[missing ?? "failed"]}</figcaption>
    </figure>
  );
}
