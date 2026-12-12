// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CustomerDiscovery, prospectsCsv } from "@/components/workspace/customers/customer-discovery";
import { ProductIntelligence } from "@/components/workspace/product/product-intelligence";
import { UpcomingSection } from "@/components/workspace/upcoming-section";
import { fixtureProfile, fixtureProspect, fixtureSnapshot } from "@/test/fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

describe("Product Intelligence", () => {
  it("leads with core value and keeps the factual profile expandable", () => {
    render(<ProductIntelligence snapshot={fixtureSnapshot()} profile={fixtureProfile} />);
    expect(screen.getByRole("heading", { name: "Rotas done before the lunch rush." })).toBeTruthy();
    expect(screen.getByText("Factual product profile")).toBeTruthy();
    expect(screen.getAllByText("On your site").length).toBeGreaterThan(0);
  });
});

describe("Customer Discovery", () => {
  it("does not start research on navigation", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    render(<CustomerDiscovery snapshot={fixtureSnapshot()} />);
    expect(screen.getByRole("button", { name: "Discover customers" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
  it("does not advance a saved run on navigation", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const research = { status: "queued" as const, step: "read" as const, startedAt: "2026-12-12T00:00:00Z", updatedAt: "2026-12-12T00:00:00Z", progress: { queries: 2, candidates: 2, pagesRead: 1, pagesPlanned: 4 }, result: null, error: null };
    render(<CustomerDiscovery snapshot={fixtureSnapshot({ research })} />);
    expect(screen.getByRole("button", { name: "Resume research" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
  it("filters prospects, opens evidence details and exports quoted CSV fields", async () => {
    const user = userEvent.setup();
    const second = { ...fixtureProspect, domain: "restaurant.example", companyName: "Restaurant Group", segment: "Restaurant groups moving off spreadsheets", fit: "strong" as const };
    const research = { status: "completed" as const, step: "done" as const, startedAt: "2026-12-12T00:00:00Z", updatedAt: "2026-12-12T00:00:00Z", progress: { queries: 2, candidates: 2, pagesRead: 2, pagesPlanned: 2 }, error: null, result: { version: 1, generatedAt: "2026-12-12T00:00:00Z", completeness: "complete" as const, segments: [], prospects: [fixtureProspect, second], stats: { queries: 2, searchResults: 2, candidates: 2, pagesRead: 2, discarded: {} }, limitations: [], usage: { searchCredits: 4, scrapeCredits: 2, llmCalls: 2, llmTokens: 100 } } };
    render(<CustomerDiscovery snapshot={fixtureSnapshot({ research })} />);
    expect(screen.getAllByRole("button", { name: "View details" })).toHaveLength(2);
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter by fit" }), "strong");
    expect(screen.getAllByRole("button", { name: "View details" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "View details" }));
    expect(screen.getByText("Operations manager")).toBeTruthy();
    expect(screen.getByText(/Our managers schedule weekly shifts and staff swaps online/)).toBeTruthy();
    expect(prospectsCsv([fixtureProspect])).toContain('"https://cafeco.example/operations"');
    expect(prospectsCsv([fixtureProspect])).toContain('"CafeCo"');
    expect(prospectsCsv([{ ...fixtureProspect, companyName: "=2+2" }])).toContain('"\'=2+2"');
  });
});

describe("upcoming sections", () => {
  it.each(["market", "growth"] as const)("presents %s honestly, with no sample output", (slug) => {
    const snapshot = fixtureSnapshot();
    render(<UpcomingSection slug={slug} snapshot={snapshot} />);
    expect(screen.getByText("Not available yet")).toBeTruthy();
    expect(screen.getByText("Customer hypotheses (2 groups)")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toMatch(new RegExp(`^/analyse/${snapshot.id}/(product|website)$`));
  });

  it("reports missing groundwork as not ready", () => {
    render(<UpcomingSection slug="market" snapshot={fixtureSnapshot({ website: null, customers: null })} />);
    expect(screen.getByText("Website review").parentElement?.textContent).toMatch(/not available yet/);
    expect(screen.getByText("Product profile").parentElement?.textContent).toMatch(/ready/);
  });
});
