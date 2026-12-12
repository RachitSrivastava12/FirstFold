import { describe, expect, it } from "vitest";
import {
  DEFAULT_SECTION,
  displayName,
  progressHref,
  sectionFromPathname,
  WORKSPACE_SECTIONS,
  workspaceGate,
  workspaceHref,
} from "@/lib/workspace/sections";
import { fixtureProfile } from "@/test/fixtures";

const ID = "6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70";

describe("workspace sections", () => {
  it("has the five destinations, in journey order, with unique routes", () => {
    expect(WORKSPACE_SECTIONS.map((section) => section.slug)).toEqual(["website", "product", "customers", "market", "growth"]);
    expect(WORKSPACE_SECTIONS.filter((section) => section.status === "upcoming").map((section) => section.slug)).toEqual([
      "market",
      "growth",
    ]);
  });

  it("sends a finished analysis to Website Analysis by default", () => {
    expect(DEFAULT_SECTION).toBe("website");
    expect(workspaceHref(ID)).toBe(`/analyse/${ID}/website`);
    expect(workspaceHref(ID, "customers")).toBe(`/analyse/${ID}/customers`);
    expect(progressHref(ID)).toBe(`/analyse/${ID}`);
  });

  it("finds the active section from the pathname", () => {
    expect(sectionFromPathname(`/analyse/${ID}/product`)).toBe("product");
    expect(sectionFromPathname(`/analyse/${ID}/product/`)).toBe("product");
    expect(sectionFromPathname(`/analyse/${ID}`)).toBeNull();
    expect(sectionFromPathname(null)).toBeNull();
  });

  it("opens the workspace for complete analyses and partial results, not for running ones", () => {
    expect(workspaceGate({ status: "completed", profile: fixtureProfile })).toBe("open");
    expect(workspaceGate({ status: "failed", profile: fixtureProfile })).toBe("open");
    expect(workspaceGate({ status: "failed", profile: null })).toBe("in_progress");
    expect(workspaceGate({ status: "running", profile: fixtureProfile })).toBe("in_progress");
    expect(workspaceGate({ status: "queued", profile: null })).toBe("in_progress");
  });

  it("names the product by its verified name, falling back to the domain", () => {
    expect(displayName({ profile: fixtureProfile, domain: "tidyshift.example" })).toBe("Tidyshift");
    expect(displayName({ profile: null, domain: "tidyshift.example" })).toBe("tidyshift.example");
  });
});
