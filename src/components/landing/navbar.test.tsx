// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { accountLink, Navbar } from "@/components/landing/navbar";

afterEach(cleanup);

describe("landing navigation and accounts", () => {
  it("offers returning visitors Sign in, returning them to their workspaces", () => {
    render(<Navbar account="signed-out" />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    const signIn = within(nav).getByRole("link", { name: "Sign in" });
    expect(signIn.getAttribute("href")).toBe("/signin?next=%2Fworkspaces");
    expect(within(nav).queryByRole("link", { name: "My workspaces" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Get started" })).toBeTruthy();
  });

  it("shows My workspaces instead when signed in", () => {
    render(<Navbar account="signed-in" />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "My workspaces" }).getAttribute("href")).toBe("/workspaces");
    expect(within(nav).queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("puts the same single account link in the mobile menu", () => {
    const { container } = render(<Navbar account="signed-out" />);
    const menu = container.querySelector("#mobile-menu")!;
    expect(within(menu as HTMLElement).getAllByRole("link", { name: "Sign in", hidden: true })).toHaveLength(1);
    expect(within(menu as HTMLElement).queryByRole("link", { name: "My workspaces", hidden: true })).toBeNull();
  });

  it("shows no account link until the state is known", () => {
    render(<Navbar />);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.queryByRole("link", { name: "My workspaces" })).toBeNull();
    expect(accountLink(null)).toBeNull();
  });
});
