// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { WebsiteAnalysis } from "@/components/workspace/website/website-analysis";
import { suggestionsAsText } from "@/components/workspace/website/messaging";
import { healthSummary } from "@/components/workspace/website/health-check";
import { fixtureSnapshot, fixtureWebsite } from "@/test/fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(cleanup);

function section(name: RegExp) {
  return screen.getByRole("heading", { name }).closest("section") as HTMLElement;
}

describe("Website Analysis", () => {
  it("leads with the verified headline, the takeaway and the first fix", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    expect(screen.getByText("“Next week's rota, done before the lunch rush”")).toBeTruthy();
    expect(screen.getByText(/not who it's for until they scroll/)).toBeTruthy();
    const firstFix = screen.getByRole("link", { name: /Fix this first/ });
    expect(firstFix.getAttribute("href")).toBe("#fix-1");
    expect(firstFix.textContent).toContain("Name cafés in the headline");
  });

  it("shows every health dimension with a qualitative status, never a score", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    const health = section(/Website health/);
    expect(within(health).getAllByRole("listitem")).toHaveLength(6);
    expect(within(health).getByText("Needs attention")).toBeTruthy();
    expect(within(health).getByText("Not enough evidence")).toBeTruthy();
    expect(within(health).getByText("We couldn't judge this from the pages we read.")).toBeTruthy();
    expect(health.textContent).not.toMatch(/\d+\s*%|\/\s*10|score/i);
    expect(healthSummary(fixtureWebsite.health)).toBe("4 clear · 1 needs attention · 1 without enough evidence");
  });

  it("lists fixes in priority order, the first one open with its evidence and source", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    const first = document.getElementById("fix-1") as HTMLDetailsElement;
    const second = document.getElementById("fix-2") as HTMLDetailsElement;
    expect(first.open).toBe(true);
    expect(second.open).toBe(false);
    expect(first.textContent).toContain("High priority");
    expect(first.textContent).toContain("Add 'for cafés and restaurants' to the headline.");
    expect(first.textContent).toContain("Show the hero to five owners");
    // Evidence is collapsed until asked for. (jsdom doesn't toggle or lay out
    // <details>, so the interaction itself is covered by the browser QA.)
    const evidence = within(first).getByText("What we saw").closest("details") as HTMLDetailsElement;
    expect(evidence.open).toBe(false);
    expect(within(evidence).getByText("Next week's rota, done before the lunch rush", { selector: "blockquote span" })).toBeTruthy();
    const source = within(evidence).getByRole("link", { hidden: true });
    expect(source.textContent).toContain("Source: Homepage");
    expect(source.getAttribute("href")).toBe("https://tidyshift.example/");
    // No verified quote: no quote is shown, only the claim.
    expect(second.querySelector("blockquote")).toBeNull();
  });

  it("separates suggestions to test from copy worth keeping", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    const messaging = section(/Messaging, before and after/);
    expect(messaging.textContent).toMatch(/not guaranteed improvements/);
    expect(within(messaging).getByText("Café rotas, done before the lunch rush")).toBeTruthy();
    expect(within(messaging).getByRole("button", { name: "Copy: suggested headline" })).toBeTruthy();
    expect(within(messaging).getByText("Keep it")).toBeTruthy();
    expect(within(messaging).getByText("We couldn't identify your current main button label on the pages we read.")).toBeTruthy();
    expect(suggestionsAsText(fixtureWebsite.messaging)).toBe("Headline: Café rotas, done before the lunch rush");
  });

  it("lists the pages read, without claiming to have read the whole site", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    const evidence = section(/Evidence and method/);
    expect(evidence.textContent).toMatch(/We read 2 pages/);
    expect(evidence.textContent).toMatch(/may still be explained on a page we didn't read/);
    expect(within(evidence).getByText("first part only")).toBeTruthy();
  });

  it("falls back to the words we read, clearly labelled, when there's no screenshot", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot()} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Not a screenshot · text from your homepage")).toBeTruthy();
    expect(screen.getByText(/We couldn't capture a screenshot/)).toBeTruthy();
  });

  it("swaps an expired screenshot for the words we read when it fails to load", () => {
    const expired = "https://storage.googleapis.com/shot.png?Expires=1765000000&Signature=x";
    const snapshot = fixtureSnapshot();
    render(<WebsiteAnalysis snapshot={{ ...snapshot, homepage: { ...snapshot.homepage!, screenshotUrl: expired } }} />);
    const image = screen.getByRole("img");
    expect(image.getAttribute("src")).toBe(expired);
    fireEvent.error(image);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("Not a screenshot · text from your homepage")).toBeTruthy();
    expect(screen.getByText(/this one has expired/)).toBeTruthy();
  });

  it("doesn't pretend older analyses have a website review", () => {
    render(<WebsiteAnalysis snapshot={fixtureSnapshot({ website: null })} />);
    expect(screen.getByRole("heading", { name: "This analysis doesn't include a website review" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Analyse tidyshift.example again" })).toBeTruthy();
    expect(screen.getByText("Your homepage's first heading")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Website health/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Fix this first/ })).toBeNull();
  });

  it("handles a review with no fixes and no strengths", () => {
    const quiet = { ...fixtureWebsite, fixes: [], strengths: [] };
    render(<WebsiteAnalysis snapshot={fixtureSnapshot({ website: quiet })} />);
    expect(screen.getByText(/Nothing urgent stood out/)).toBeTruthy();
    expect(screen.getByText(/didn't find anything on the pages we read that clearly needs fixing/)).toBeTruthy();
    expect(screen.getByText(/couldn't back any strengths with quotes/)).toBeTruthy();
  });
});
