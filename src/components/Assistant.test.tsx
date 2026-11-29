import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("Ask Stavoz", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks with a summary of the demo business and shows the answer as a list", async () => {
    const fetch = vi.fn(async () => Response.json({ answer: "Order these soon:\n- Unsalted butter, 454 g\n- Cake boxes, 10 in", remaining: 4, limit: 5 }));
    vi.stubGlobal("fetch", fetch);
    renderApp(<App />, { route: "/ask" });
    expect(screen.getByRole("heading", { name: "Ask Stavoz" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "What should I reorder this week?" }));

    expect(await screen.findByText("Cake boxes, 10 in", { selector: "li" })).toBeInTheDocument();
    expect(screen.getByText(/4 of 5 questions left today/)).toBeInTheDocument();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/assistant/ask");
    const body = JSON.parse(String(init.body));
    expect(body.question).toBe("What should I reorder this week?");
    expect(body.businessId).toBeNull();
    expect(body.context).toContain("Products, most urgent first");
    expect(new Headers(init.headers).has("Authorization")).toBe(false);
  });

  it("shows the limit message and keeps the question to try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "That's today's 5 questions. Pro gets 100 a day.", remaining: 0, limit: 5 }, { status: 429 })));
    renderApp(<App />, { route: "/ask" });
    await userEvent.type(screen.getByLabelText("Your question"), "How much flour do I have?{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("That's today's 5 questions.");
    expect(screen.getByLabelText("Your question")).toHaveValue("How much flour do I have?");
  });

  it("can be left for another page, even where scrolling returns a promise (newer Chrome)", async () => {
    const scroll = vi.fn(() => Promise.resolve());
    Object.defineProperty(Element.prototype, "scrollIntoView", { value: scroll, configurable: true, writable: true });
    renderApp(<App />, { route: "/ask" });
    expect(scroll).toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name: "Settings" }));
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("opens from the menu", async () => {
    renderApp(<App />);
    await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name: "Ask Stavoz" }));
    expect(screen.getByRole("heading", { name: "Ask Stavoz" })).toBeInTheDocument();
  });
});
