// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CopyButton } from "@/components/workspace/copy-button";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CopyButton", () => {
  it("copies the exact text and confirms it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<CopyButton text="Café rotas, done before the lunch rush" description="suggested headline" />);

    await user.click(screen.getByRole("button", { name: "Copy: suggested headline" }));

    expect(writeText).toHaveBeenCalledWith("Café rotas, done before the lunch rush");
    expect(screen.getByRole("button").textContent).toContain("Copied");
    expect(screen.getByRole("status").textContent).toBe("Copied to clipboard");
  });

  it("says so when the clipboard isn't available", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<CopyButton text="x" />);

    await user.click(screen.getByRole("button"));

    expect(screen.getByRole("button").textContent).toContain("Select to copy");
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't copy/);
  });
});
