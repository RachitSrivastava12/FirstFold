"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The analysed site's favicon, loaded from the site itself in the browser
 * (never fetched by our server). Until it loads, or if there isn't one, a
 * monogram stands in, so a missing favicon never shows as a broken image.
 */
export function SiteIcon({ domain, name, className }: { domain: string; name: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const candidate = `https://${domain}/favicon.ico`;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.onload = () => {
      if (probe.naturalWidth > 0) setSrc(candidate);
    };
    probe.src = candidate;
    return () => {
      probe.onload = null;
    };
  }, [domain]);

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-[0.55rem] border border-ink/10 bg-white",
        className,
      )}
    >
      {src ? (
        // A favicon of unknown origin and size: next/image would need a remote pattern for every site.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" referrerPolicy="no-referrer" className="size-[62%] object-contain" />
      ) : (
        <span className="font-display text-[0.8em] font-bold uppercase text-ink">{name.trim().charAt(0) || "?"}</span>
      )}
    </span>
  );
}
