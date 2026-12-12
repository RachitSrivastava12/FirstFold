import type { ReactNode } from "react";
import { ClaimMeta, EvidenceToggle, toSourceMap, type SourceMap } from "@/components/analysis/evidence";
import type { AnalysisSnapshot } from "@/lib/analysis/types";
import type { Fact, ProductProfile } from "@/lib/intelligence/schema";

type ProductProps = { snapshot: AnalysisSnapshot; profile: ProductProfile };

export function ProductIntelligence({ snapshot, profile }: ProductProps) {
  const sources = toSourceMap(snapshot.sources);
  const unknowns = [...new Set([...profile.missingInformation, ...profile.uncertainties])].slice(0, 5);

  return (
    <div className="workspace-container space-y-8 py-8">
      <CoreValue profile={profile} sources={sources} />
      <div className="grid gap-7 lg:grid-cols-2">
        <InsightList title="Adoption drivers" empty="No specific driver identified.">
          {profile.adoptionDrivers.map((item) => (
            <li key={item.value} className="py-3 text-sm">
              {item.value}
              <EvidenceToggle evidence={item.evidence} keys={item.sources} sources={sources} />
            </li>
          ))}
        </InsightList>
        <InsightList title="Monetisation opportunities" empty="No specific opportunity identified.">
          {profile.monetisationFeatures.map((item) => (
            <li key={item.feature} className="py-3 text-sm">
              <strong>{item.feature}</strong>
              <p className="text-muted">{item.whyPay}</p>
              <span className="text-xs text-muted">
                {item.onPaidPlan === "unclear"
                  ? "Plan placement unclear"
                  : item.onPaidPlan === "yes"
                    ? "Shown on paid plan"
                    : "Not shown on paid plan"}
                {" · "}
                {item.verified ? "website evidence" : "hypothesis"}
              </span>
              <EvidenceToggle evidence={item.evidence} keys={item.sources} sources={sources} />
            </li>
          ))}
        </InsightList>
      </div>
      {profile.useCases.length > 1 && (
        <InsightList title="Other concrete workflows">
          {profile.useCases.slice(1).map((item) => (
            <li key={item.workflow} className="py-3 text-sm">
              <strong>{item.workflow}</strong>
              <p className="text-muted">{item.who} · {item.outcome}</p>
              <EvidenceToggle evidence={item.evidence} keys={item.sources} sources={sources} />
            </li>
          ))}
        </InsightList>
      )}
      <div className="grid gap-7 lg:grid-cols-2">
        <InsightList title="Potentially underserved use cases" empty="None stood out from the pages read.">
          {profile.underservedUseCases.map((item) => (
            <li key={item.useCase} className="py-3 text-sm">
              <strong>{item.useCase}</strong>
              <p className="text-muted">Hypothesis for {item.audience}: {item.why}</p>
              <p className="text-xs text-scribble">Check: {item.howToValidate}</p>
            </li>
          ))}
        </InsightList>
        <InsightList title="Reversible positioning tests" empty="No specific test identified.">
          {profile.positioningExperiments.map((item) => (
            <li key={item.hypothesis} className="py-3 text-sm">
              <strong>{item.change}</strong>
              <p className="text-muted">Hypothesis: {item.hypothesis}</p>
              <p className="text-xs text-scribble">
                Test: {item.howToTest} · Signal: {item.successSignal}
              </p>
            </li>
          ))}
          {!profile.positioningExperiments.length && profile.positioningRecommendation && (
            <li className="py-3 text-sm">
              {profile.positioningRecommendation.recommendation}
              <p className="text-xs text-scribble">
                Test: {profile.positioningRecommendation.howToValidate}
              </p>
            </li>
          )}
        </InsightList>
      </div>
      <PricingComparison profile={profile} />
      {unknowns.length > 0 && (
        <InsightList title="Important unknowns">
          {unknowns.map((item) => (
            <li key={item} className="py-2 text-sm text-muted">{item}</li>
          ))}
        </InsightList>
      )}
      <FactualProfile profile={profile} sources={sources} />
    </div>
  );
}

function CoreValue({ profile, sources }: { profile: ProductProfile; sources: SourceMap }) {
  const workflow = profile.useCases[0];
  return (
    <section className="rounded-[1.25rem] border border-sand-deep bg-white p-6 shadow-tile">
      <p className="font-mono text-xs uppercase text-muted">
        Core value · {profile.valueProposition.basis === "observed" ? "website fact" : "interpretation"}
      </p>
      <h2 className="mt-2 max-w-3xl font-display text-2xl font-bold tracking-tight">
        {profile.valueProposition.value ?? profile.description.value ?? "Core value is unclear"}
      </h2>
      <ClaimMeta
        basis={profile.valueProposition.basis}
        evidence={profile.valueProposition.evidence}
        keys={profile.valueProposition.sources}
        sources={sources}
      />
      {workflow && (
        <p className="mt-4 border-t border-sand-deep pt-4 text-sm">
          <strong>Customer workflow:</strong> {workflow.workflow} → {workflow.outcome}
        </p>
      )}
    </section>
  );
}

function InsightList({ title, children, empty }: { title: string; children: ReactNode; empty?: string }) {
  const isEmpty = Array.isArray(children) && children.every((child) => child == null || child === false);
  return (
    <section>
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <ul className="mt-3 divide-y divide-sand-deep rounded-xl border border-sand-deep bg-white px-4">
        {isEmpty ? <li className="py-3 text-sm text-muted">{empty}</li> : children}
      </ul>
    </section>
  );
}

function PricingComparison({ profile }: { profile: ProductProfile }) {
  return (
    <section>
      <h2 className="font-display text-xl font-bold">Pricing on the site</h2>
      {profile.pricingPlans.length ? (
        <div className="mt-3 overflow-x-auto rounded-xl border border-sand-deep bg-white">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead>
              <tr>
                <th className="p-3">Plan</th>
                <th className="p-3">Price</th>
                <th className="p-3">Highlights</th>
              </tr>
            </thead>
            <tbody>
              {profile.pricingPlans.map((plan) => (
                <tr key={plan.name} className="border-t border-sand-deep">
                  <th className="p-3">{plan.name}</th>
                  <td className="p-3">{plan.price ?? "Not stated"} {plan.period ?? ""}</td>
                  <td className="p-3">{plan.highlights.join(" · ") || "Not stated"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">{profile.pricing.value ?? "No verifiable plan comparison."}</p>
      )}
    </section>
  );
}

function FactualProfile({ profile, sources }: { profile: ProductProfile; sources: SourceMap }) {
  return (
    <details className="rounded-xl border border-sand-deep bg-white p-5">
      <summary className="cursor-pointer font-display font-semibold">Factual product profile</summary>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <ProfileFact label="Product" fact={profile.description} sources={sources} />
        <ProfileFact label="Audience" fact={profile.targetAudience} sources={sources} />
        <ProfileFact label="Problem" fact={profile.primaryProblem} sources={sources} />
        <ProfileFact label="Business model" fact={profile.businessModel} sources={sources} />
        <ProfileFact label="Positioning" fact={profile.currentPositioning} sources={sources} />
      </div>
      {profile.companyClaims.length > 0 && (
        <div className="mt-5 border-t border-sand-deep pt-4">
          <p className="text-xs uppercase text-muted">Company claims · independently unverified</p>
          {profile.companyClaims.map((item) => (
            <p key={item.claim} className="mt-2 text-sm">{item.claim}</p>
          ))}
        </div>
      )}
    </details>
  );
}

function ProfileFact({ label, fact, sources }: { label: string; fact: Fact; sources: SourceMap }) {
  return (
    <div>
      <p className="text-xs uppercase text-muted">{label}</p>
      <p className="mt-1 text-sm">{fact.value ?? "Not stated"}</p>
      <ClaimMeta
        basis={fact.basis}
        evidence={fact.evidence}
        keys={fact.sources}
        sources={sources}
      />
    </div>
  );
}
