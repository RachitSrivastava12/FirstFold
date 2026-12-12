// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CustomerDiscovery } from "@/components/workspace/customers/customer-discovery";
import { ProductIntelligence } from "@/components/workspace/product/product-intelligence";
import { UpcomingSection } from "@/components/workspace/upcoming-section";
import { fixtureCustomers, fixtureProfile, fixtureSnapshot } from "@/test/fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

describe("Product Intelligence", () => {
  it("shows the profile with each claim's basis and evidence", () => {
    render(<ProductIntelligence snapshot={fixtureSnapshot()} profile={fixtureProfile} />);
    expect(screen.getByText("Tidyshift")).toBeTruthy();
    expect(screen.getByText("Lead with the Square POS integration.")).toBeTruthy();
    expect(screen.getAllByText("On your site").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Our reading").length).toBeGreaterThan(0);
    // Unknowns are stated, not filled in.
    expect(screen.getAllByText("Not stated on the pages we read.")).toHaveLength(2);
    expect(screen.getByText(/don't claim a clear differentiator/)).toBeTruthy();
  });
});

describe("Customer Discovery", () => {
  it("frames segments as hypotheses and keeps real prospects separate", () => {
    render(<CustomerDiscovery snapshot={fixtureSnapshot()} />);
    expect(screen.getByRole("heading", { name: "Customer hypotheses" }).parentElement?.textContent).toMatch(/not leads/);
    const prospects = screen.getByRole("heading", { name: "Real prospects" }).closest("section") as HTMLElement;
    expect(prospects.textContent).toMatch(/Not available yet/);
    expect(prospects.textContent).toMatch(/won't make any up/);
  });

  it("explores one hypothesis at a time with an accessible tab list", async () => {
    const user = userEvent.setup();
    render(<CustomerDiscovery snapshot={fixtureSnapshot()} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Why they'd try it")).toBeTruthy();
    expect(within(panel).getByText("Opening another location")).toBeTruthy();

    tabs[0].focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("tab")[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getAllByRole("tab")[1]);
    expect(within(screen.getByRole("tabpanel")).getByRole("heading", { name: "Restaurant groups moving off spreadsheets" })).toBeTruthy();
  });

  it("shows older analyses' single motivation list honestly", () => {
    const legacy = {
      ...fixtureCustomers,
      segments: [{ ...fixtureCustomers.segments[0], adoptionDrivers: [], purchaseTriggers: [], buyingMotivations: ["Save time"] }],
    };
    render(<CustomerDiscovery snapshot={fixtureSnapshot({ customers: legacy })} />);
    expect(screen.getByText("What motivates them")).toBeTruthy();
    expect(screen.queryByText("What would make them pay")).toBeNull();
  });

  it("explains a failed customer stage and links back to retry it", () => {
    const snapshot = fixtureSnapshot({ status: "failed", customers: null });
    snapshot.stages = snapshot.stages.map((stage) =>
      stage.id === "identify_customers"
        ? { ...stage, status: "failed", error: { code: "provider_quota", message: "Try again tomorrow.", retryable: true } }
        : stage,
    );
    render(<CustomerDiscovery snapshot={snapshot} />);
    expect(screen.getByText(/Try again tomorrow. Your website analysis and product profile are unaffected./)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Retry on the analysis page/ }).getAttribute("href")).toBe(`/analyse/${snapshot.id}`);
    expect(screen.queryByRole("tab")).toBeNull();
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
