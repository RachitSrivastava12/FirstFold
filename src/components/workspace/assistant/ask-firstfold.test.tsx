// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AskFirstFold } from "@/components/workspace/assistant/ask-firstfold";

const path = { current: "/analyse/6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70/opportunities" };
vi.mock("next/navigation", () => ({ usePathname: () => path.current }));

const ID = "6f1c2a8e-3b7d-4c5e-9a1f-2b3c4d5e6f70";

function streamResponse(text: string) {
  return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(text)); controller.close(); } }), { status: 200 });
}

beforeEach(() => {
  sessionStorage.clear();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Ask FirstFold drawer", () => {
  it("shows page-specific suggestions and streams an answer with only page + conversation sent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse("**Verified:** approach [Acme](https://acme.example/)"));
    vi.stubGlobal("fetch", fetchMock);
    render(<AskFirstFold analysisId={ID} productName="Tidyshift" />);
    await userEvent.click(screen.getByRole("button", { name: "Ask FirstFold" }));
    expect(screen.getByText("Tidyshift")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Which prospects should I approach first?" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Acme" })).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/analyses/${ID}/assistant`);
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(["messages", "page"]);
    expect(JSON.parse(init.body).page).toBe("opportunities");
  });

  it("asks a signed-out founder to sign in", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: { code: "auth_required", message: "Sign in to use Ask FirstFold." } }, { status: 401 })));
    render(<AskFirstFold analysisId={ID} productName="Tidyshift" />);
    await userEvent.click(screen.getByRole("button", { name: "Ask FirstFold" }));
    await userEvent.type(screen.getByLabelText("Ask a question about your workspace"), "hello{Enter}");
    await waitFor(() => expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toContain("/signin?next="));
  });

  it("offers retry after a failure, and clears the conversation", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { code: "unavailable", message: "Ask FirstFold is unavailable right now." } }, { status: 503 }))
      .mockResolvedValueOnce(streamResponse("Second try worked."));
    vi.stubGlobal("fetch", fetchMock);
    render(<AskFirstFold analysisId={ID} productName="Tidyshift" />);
    await userEvent.click(screen.getByRole("button", { name: "Ask FirstFold" }));
    await userEvent.type(screen.getByLabelText("Ask a question about your workspace"), "hello{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("Second try worked.")).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([{ role: "user", content: "hello" }]);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("Second try worked.")).toBeNull();
  });

  it("is not shown on pages without an assistant", () => {
    path.current = `/analyse/${ID}/product`;
    render(<AskFirstFold analysisId={ID} productName="Tidyshift" />);
    expect(screen.queryByRole("button", { name: "Ask FirstFold" })).toBeNull();
    path.current = `/analyse/${ID}/opportunities`;
  });
});
