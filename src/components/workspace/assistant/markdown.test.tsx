// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown, safeHref } from "@/components/workspace/assistant/markdown";

afterEach(cleanup);

describe("assistant Markdown", () => {
  it("renders lists, emphasis and safe links", () => {
    const { container } = render(<Markdown text={"## Plan\n- **Verified:** [Acme](https://acme.example/post)\n- second\n\n1. one\n2. two"} />);
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("Verified:");
    const link = screen.getByRole("link", { name: "Acme" });
    expect(link.getAttribute("href")).toBe("https://acme.example/post");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("never renders HTML or unsafe links from model output", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"> [click](javascript:alert(1)) <script>alert(2)</script>'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("<img");
  });

  it("accepts only http(s) URLs", () => {
    expect(safeHref("https://a.example/")).toBe("https://a.example/");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,hi")).toBeNull();
  });
});
