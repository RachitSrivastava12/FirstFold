// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MobileTabBar, SidebarNav } from "@/components/workspace/workspace-nav";

const ID = "6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70";
let pathname = `/analyse/${ID}/product`;
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

afterEach(() => {
  cleanup();
  pathname = `/analyse/${ID}/product`;
});

describe("workspace navigation", () => {
  it.each([
    ["sidebar", SidebarNav],
    ["mobile tab bar", MobileTabBar],
  ])("links all five sections from the %s", (_name, Nav) => {
    render(<Nav analysisId={ID} />);
    const links = within(screen.getByRole("navigation", { name: "Workspace" })).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `/analyse/${ID}/website`,
      `/analyse/${ID}/product`,
      `/analyse/${ID}/customers`,
      `/analyse/${ID}/market`,
      `/analyse/${ID}/growth`,
    ]);
  });

  it("marks exactly the current page", () => {
    render(<SidebarNav analysisId={ID} />);
    const current = screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain("Product Intelligence");
  });

  it("follows the pathname when the page changes", () => {
    pathname = `/analyse/${ID}/growth`;
    render(<MobileTabBar analysisId={ID} />);
    const current = screen.getAllByRole("link").find((link) => link.getAttribute("aria-current") === "page");
    expect(current?.textContent).toContain("Growth");
  });

  it("says which sections aren't available yet", () => {
    render(<SidebarNav analysisId={ID} />);
    const upcoming = screen.getAllByRole("link").filter((link) => link.textContent?.includes("not available yet"));
    expect(upcoming.map((link) => link.getAttribute("href"))).toEqual([`/analyse/${ID}/market`, `/analyse/${ID}/growth`]);
  });
});
