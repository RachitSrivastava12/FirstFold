import type { ReactNode } from "react";
import {
  CustomersDrawing,
  GrowthDrawing,
  IntelligenceDrawing,
  MarketDrawing,
  Tile,
  WebsiteDrawing,
} from "@/components/landing/hero-illustrations";
import type { SectionSlug } from "@/lib/workspace/sections";
import { cn } from "@/lib/utils";

/** The same five hand-drawn tiles the landing page introduces, one per section. */
const ART: Record<SectionSlug, { drawing: ReactNode; tone: string; tilt: string }> = {
  overview: { drawing: <IntelligenceDrawing />, tone: "bg-sun-soft text-ink", tilt: "-rotate-3" },
  opportunities: { drawing: <CustomersDrawing />, tone: "bg-sun-soft text-ink", tilt: "rotate-6" },
  intelligence: { drawing: <MarketDrawing />, tone: "bg-sand text-ink", tilt: "-rotate-3" },
  tracker: { drawing: <GrowthDrawing />, tone: "bg-white text-ink", tilt: "rotate-6" },
  website: { drawing: <WebsiteDrawing />, tone: "bg-white text-ink", tilt: "-rotate-3" },
  product: { drawing: <IntelligenceDrawing />, tone: "bg-ink text-cream", tilt: "rotate-6" },
  customers: { drawing: <CustomersDrawing />, tone: "bg-sun-soft text-ink", tilt: "-rotate-6" },
  market: { drawing: <MarketDrawing />, tone: "bg-sand text-ink", tilt: "-rotate-3" },
  growth: { drawing: <GrowthDrawing />, tone: "bg-leaf-soft text-ink", tilt: "rotate-6" },
};

export function SectionTile({ slug, size = "sm", className }: { slug: SectionSlug; size?: "sm" | "md" | "lg"; className?: string }) {
  const art = ART[slug];
  return (
    <Tile size={size} className={cn(art.tone, art.tilt, className)}>
      {art.drawing}
    </Tile>
  );
}
