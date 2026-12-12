// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WebsiteInput } from "@/components/ui/website-input";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function submit(value: string) {
  const user = userEvent.setup();
  render(<WebsiteInput inputId="website-url" />);
  const input = screen.getByLabelText("Your website address");
  if (value) await user.type(input, value);
  await user.click(screen.getByRole("button", { name: /find opportunities/i }));
  return { user, input };
}

describe("landing page submission", () => {
  it("normalises the address, starts an analysis and opens the analysis screen", async () => {
    fetchMock.mockResolvedValue(json({ analysisId: "4f6c1b8e-2b7a-4d36-9c55-0e1f2a3b4c5d", reused: false }, 201));
    await submit("www.acme.io");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/analyse/4f6c1b8e-2b7a-4d36-9c55-0e1f2a3b4c5d"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/analyses");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ url: "https://www.acme.io/" });
    expect(screen.getByRole("status").textContent).toMatch(/starting your analysis of acme\.io/i);
  });

  it("validates in the browser without calling the server", async () => {
    await submit("localhost:3000");
    expect((await screen.findByRole("alert")).textContent).toMatch(/public website/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for an address when the field is empty", async () => {
    const { input } = await submit("");
    expect((await screen.findByRole("alert")).textContent).toMatch(/enter your website address/i);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows the server's explanation when the analysis can't start", async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: "dns_not_found", message: "The domain doesn't seem to exist. Check the spelling and try again." } }, 422),
    );
    await submit("acme-does-not-exist.io");
    expect((await screen.findByRole("alert")).textContent).toMatch(/domain doesn't seem to exist/i);
    expect(push).not.toHaveBeenCalled();
  });

  it("explains rate limits", async () => {
    fetchMock.mockResolvedValue(
      json({ error: { code: "rate_limited", message: "To keep FirstFold free to explore, analyses are limited per hour." } }, 429),
    );
    await submit("acme.io");
    expect((await screen.findByRole("alert")).textContent).toMatch(/limited per hour/i);
  });

  it("handles network failures", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await submit("acme.io");
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't reach firstfold/i);
  });

  it("ignores repeated clicks while a submission is in flight", async () => {
    let resolve: (value: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user } = await submit("acme.io");
    const button = screen.getByRole("button", { name: /find opportunities/i });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await user.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(json({ analysisId: "4f6c1b8e-2b7a-4d36-9c55-0e1f2a3b4c5d", reused: false }, 201));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });
});
