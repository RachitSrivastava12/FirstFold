import type { CSSProperties, ReactNode } from "react";
import { CurvedArrow } from "@/components/ui/scribbles";
import { cn } from "@/lib/utils";

/*
 * Five small hand-drawn "app icon" tiles, one per thing FirstFold does.
 * They're plain SVG (no client JS); the tilt, hover lift and caption are CSS.
 */

const stroke = {
  stroke: "currentColor",
  strokeWidth: 2.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
} as const;

export function WebsiteDrawing() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <rect x="7" y="11" width="46" height="38" rx="5" {...stroke} className="fill-white" />
      <path d="M7 19.5h46" {...stroke} />
      <circle cx="12.5" cy="15.3" r="1.3" className="fill-coral" />
      <circle cx="17" cy="15.3" r="1.3" className="fill-sun" />
      <circle cx="21.5" cy="15.3" r="1.3" className="fill-leaf" />
      <path d="M13 27.5h18" stroke="var(--color-sun)" strokeWidth="5" strokeLinecap="round" />
      <path d="M13 27.5h18" {...stroke} strokeWidth="1.6" />
      <path d="M13 34.5h13M13 40.5h9" {...stroke} strokeWidth="1.8" className="text-faint" />
      <circle cx="41" cy="39" r="9" {...stroke} strokeWidth="2.8" className="fill-sun-soft" />
      <path d="M37.5 35.8a4.6 4.6 0 0 1 4.6-1.4" {...stroke} strokeWidth="1.8" />
      <path d="m47.6 45.6 7.6 7.6" {...stroke} strokeWidth="4.6" />
    </svg>
  );
}

export function CustomersDrawing() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <circle cx="17" cy="28" r="5" {...stroke} className="fill-white" />
      <path d="M8.5 45c1-6 4.5-9 8.5-9s7.5 3 8.5 9" {...stroke} />
      <circle cx="47" cy="28" r="5" {...stroke} className="fill-white" />
      <path d="M38.5 45c1-6 4.5-9 8.5-9s7.5 3 8.5 9" {...stroke} />
      <circle cx="32" cy="24" r="5.5" {...stroke} className="fill-sun" />
      <path d="M22.5 43c1.2-7 5-10.5 9.5-10.5S40.3 36 41.5 43" {...stroke} className="fill-sun" />
      <path
        d="M21 16.5c6.5-7.5 21-6.5 23.5 4.5 2.4 10.5-3 23-14.5 23-9.5 0-13-9-11-17 1.2-5 4.5-8 9-9.5"
        {...stroke}
        strokeWidth="2"
        className="text-coral"
      />
    </svg>
  );
}

export function IntelligenceDrawing() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <rect x="11" y="33" width="15" height="15" rx="3" {...stroke} />
      <rect x="29.5" y="33" width="15" height="15" rx="3" {...stroke} className="fill-sun text-sun" />
      <rect x="20.5" y="16.5" width="15" height="15" rx="3" {...stroke} />
      <path
        d="M49 9.5c.8 5 1.8 6 6.8 6.8-5 .8-6 1.8-6.8 6.8-.8-5-1.8-6-6.8-6.8 5-.8 6-1.8 6.8-6.8Z"
        className="fill-sun"
      />
      <path d="M52 38.5h4M54 36.5v4" {...stroke} strokeWidth="1.8" />
    </svg>
  );
}

export function MarketDrawing() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <path d="M8 18.5 23 13l17 6 16-5.5v33L40 52l-17-6-15 5.5v-33Z" {...stroke} className="fill-white" />
      <path d="M23 13v33M40 19v33" {...stroke} strokeWidth="1.6" className="text-faint" />
      <path
        d="M13.5 42.5c4-5 8.5-1.5 12-6s6-8.5 11-7.5c4 .8 6.5-3.5 9-5.5"
        {...stroke}
        strokeWidth="2"
        strokeDasharray="0.5 4.5"
        className="text-scribble"
      />
      <path d="m45.5 19.5 5 5m0-5-5 5" {...stroke} strokeWidth="2.6" className="text-coral" />
    </svg>
  );
}

export function GrowthDrawing() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="size-full">
      <path d="M32 51V27" {...stroke} />
      <path d="M32 39c-8.5 0-14-5.5-14-12.5 8.5 0 14 5.5 14 12.5Z" {...stroke} className="fill-leaf" />
      <path d="M32 32.5c1.5-8 8-13.5 16-13.5 0 8.5-6.5 14-16 13.5Z" {...stroke} className="fill-leaf" />
      <path d="M17 51.5h30" {...stroke} />
      <path d="M45.5 13 51 7.5l5.5 5.5M51 7.5v11" {...stroke} strokeWidth="2.2" />
    </svg>
  );
}

type TileProps = {
  children: ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg";
};

/** A tilted, slightly lifted square that holds one drawing. */
export function Tile({ children, className, size = "md" }: TileProps) {
  return (
    <span
      className={cn(
        "flex items-center justify-center border border-ink/10 shadow-tile",
        size === "sm" && "size-12 rounded-[0.9rem] p-1.5",
        size === "md" && "size-14 rounded-[1.05rem] p-1.5 sm:size-[4.25rem] sm:rounded-[1.25rem] sm:p-2",
        size === "lg" && "size-[4.5rem] rounded-[1.35rem] p-2 sm:size-[5.5rem] sm:rounded-[1.6rem] sm:p-2.5",
        className,
      )}
    >
      {children}
    </span>
  );
}

type HeroTile = {
  label: string;
  drawing: ReactNode;
  tone: string;
  tilt: number;
  lift: string;
  size: "md" | "lg";
};

const heroTiles: HeroTile[] = [
  { label: "Customer discovery", drawing: <CustomersDrawing />, tone: "bg-sun-soft text-ink", tilt: -9, lift: "sm:translate-y-3", size: "md" },
  { label: "Product intelligence", drawing: <IntelligenceDrawing />, tone: "bg-ink text-cream", tilt: 6, lift: "sm:translate-y-0.5", size: "md" },
  { label: "Website analysis", drawing: <WebsiteDrawing />, tone: "bg-white text-ink", tilt: -3, lift: "", size: "lg" },
  { label: "Market opportunities", drawing: <MarketDrawing />, tone: "bg-sand text-ink", tilt: -5, lift: "sm:translate-y-0.5", size: "md" },
  { label: "Growth plan", drawing: <GrowthDrawing />, tone: "bg-leaf-soft text-ink", tilt: 8, lift: "sm:translate-y-3", size: "md" },
];

export function HeroIllustrations() {
  return (
    <div className="relative mx-auto w-fit">
      <p
        aria-hidden="true"
        className="absolute -top-9 left-1/2 flex -translate-x-[115%] items-start gap-0.5 font-hand text-xl font-bold text-ink sm:-top-11 sm:text-2xl"
      >
        <span className="-rotate-6">yours</span>
        <CurvedArrow className="mt-2 w-9 text-scribble sm:w-11" />
      </p>

      <ul aria-label="What FirstFold looks at" className="flex items-end justify-center gap-2.5 sm:gap-4">
        {heroTiles.map((tile, index) => (
          <li
            key={tile.label}
            className={cn("group/tile reveal relative flex flex-col items-center", tile.lift)}
            style={{ "--reveal-delay": `${80 + index * 60}ms` } as CSSProperties}
          >
            <span
              className="block rotate-(--tilt) transition-[rotate,translate] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/tile:-translate-y-1.5 group-hover/tile:rotate-0 motion-reduce:transition-none"
              style={{ "--tilt": `${tile.tilt}deg` } as CSSProperties}
            >
              <Tile size={tile.size} className={tile.tone}>
                {tile.drawing}
              </Tile>
            </span>
            <span className="pointer-events-none absolute top-full mt-2 whitespace-nowrap font-hand text-lg font-bold leading-none text-muted opacity-0 transition-opacity duration-200 group-hover/tile:opacity-100 max-sm:sr-only">
              {tile.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
