import { ArrowUpRight } from "lucide-react";
import type { Opportunity, ProfileKind } from "@/lib/intelligence/opportunities";
import { cn } from "@/lib/utils";

const PROFILE_LABEL: Record<ProfileKind, string> = {
  website: "Website",
  x: "X",
  linkedin: "LinkedIn",
  github: "GitHub",
  hackernews: "Hacker News",
  youtube: "YouTube",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  substack: "Substack",
  other: "Profile",
};

const VIA: Record<"own_site" | "source_page" | "provider_api", string> = {
  own_site: "linked from their own site",
  source_page: "their page on the platform they wrote on",
  provider_api: "from the platform’s official API",
};

/** Active demand (they asked) versus inferred fit (they match the buyer). Never blurred. */
export function BasisBadge({ item, className }: { item: Opportunity; className?: string }) {
  const basis = item.prospect?.basis ?? (item.track === "demand" ? "active_demand" : item.track === "customers" ? "inferred_fit" : null);
  if (!basis) return null;
  return (
    <span className={cn("rounded-full px-2.5 py-1 font-semibold", basis === "active_demand" ? "bg-leaf-soft text-ink" : "border border-sand-deep text-muted", className)}>
      {basis === "active_demand" ? "Asked in their own words" : "Fits your buyer · no request"}
    </span>
  );
}

/** Profiles the prospect publishes themselves. */
export function ProfileLinks({ item, compact = false }: { item: Opportunity; compact?: boolean }) {
  const profiles = item.prospect?.profiles ?? [];
  if (!profiles.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1.5", compact ? "mt-2" : "mt-3")} aria-label="Public profiles">
      {profiles.slice(0, compact ? 4 : 8).map((profile) => (
        <li key={profile.url}>
          <a
            href={profile.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={`${PROFILE_LABEL[profile.kind]}: ${VIA[profile.verifiedVia]}`}
            className="inline-flex items-center gap-1 rounded-full border border-sand-deep bg-white px-2.5 py-1 text-xs font-semibold hover:border-ink/40"
          >
            {PROFILE_LABEL[profile.kind]}
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Who the prospect is, for the drawer: description, profiles and named decision-makers, each with its basis. */
export function ProspectDetails({ item }: { item: Opportunity }) {
  const prospect = item.prospect;
  if (!prospect) return null;
  return (
    <section>
      <h3 className="font-mono text-xs tracking-wider text-scribble uppercase">Who this is</h3>
      <p className="mt-2">
        <strong>{prospect.name}</strong>
        {prospect.kind === "person" ? " · person" : " · organisation"}
        {prospect.description ? ` · ${prospect.description}` : ""}
      </p>
      {prospect.website && (
        <a href={prospect.website} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold underline decoration-sun decoration-2 underline-offset-4">
          {prospect.website.replace(/^https?:\/\//, "").replace(/\/$/, "")} <ArrowUpRight aria-hidden="true" className="size-3" />
        </a>
      )}
      <ProfileLinks item={item} />
      {prospect.profiles.length > 0 && <p className="mt-2 text-xs text-muted">Only profiles they publish themselves are listed: hover a link to see where it came from. FirstFold never looks up private contact details.</p>}
      {prospect.people.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold">Named on their own site</p>
          <ul className="mt-1 space-y-2">
            {prospect.people.map((person) => (
              <li key={person.name} className="text-sm">
                <span className="font-semibold">{person.name}</span>{person.role ? `, ${person.role}` : ""}{" "}
                <a href={person.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-muted underline underline-offset-2">source<span className="sr-only"> for {person.name}</span></a>
                {person.relevance && <span className="block text-xs text-muted">{person.relevance}</span>}
                <span className="block text-xs text-muted italic">“{person.quote}”</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">Named publicly by the organisation. This says nothing about whether they want the product.</p>
        </div>
      )}
      {prospect.people.length === 0 && item.account?.decisionMakerRole && (
        <p className="mt-3 text-xs"><span className="font-semibold">Who to approach:</span> {item.account.decisionMakerRole}. No one in that role is named on pages we could check.</p>
      )}
    </section>
  );
}
