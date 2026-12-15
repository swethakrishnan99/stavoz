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

  it("as an agent: drafts purchase orders, explains them, and creates one only when asked", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      return body.observation
        ? Response.json({ answer: "Two suppliers have low items. Butter is the most urgent." })
        : Response.json({ answer: '{"tool":"draft_orders"}', remaining: 4, limit: 5, step: "1.abc" });
    });
    vi.stubGlobal("fetch", fetch);
    renderApp(<App />, { route: "/ask" });
    await userEvent.click(screen.getByRole("button", { name: "Create purchase orders for low-stock items" }));
    expect(await screen.findByText("Two suppliers have low items. Butter is the most urgent.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "What Ask Stavoz did" })).toHaveTextContent("Grouped by supplier and worked out quantities");
    const second = JSON.parse(String((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(second.step).toBe("1.abc");
    expect(second.observation).toContain("They are NOT created yet");

    const drafts = screen.getAllByRole("region", { name: /^Draft for / });
    expect(drafts.length).toBeGreaterThan(0);
    const first = drafts[0];
    await userEvent.click(within(first).getByRole("button", { name: "Create PO" }));
    expect(within(first).getByText(/Created PO #\d+/)).toBeInTheDocument();
  });

  it("as an agent: forecasts a period, and changes it without asking again", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      JSON.parse(String(init?.body)).observation ? Response.json({ answer: "A few items need ordering." }) : Response.json({ answer: '{"tool":"forecast","days":21}', remaining: 4, limit: 5, step: "1.abc" }),
    );
    vi.stubGlobal("fetch", fetch);
    renderApp(<App />, { route: "/ask" });
    await userEvent.click(screen.getByRole("button", { name: "How much stock do I need for the next 3 weeks?" }));
    expect(await screen.findByRole("button", { name: "3 weeks", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "1 week" }));
    expect(screen.getByRole("button", { name: "1 week", pressed: true })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("answers in words when the model doesn't pick a tool", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ answer: "Flour sells fastest.", remaining: 4, limit: 5, step: "1.abc" })));
    renderApp(<App />, { route: "/ask" });
    await userEvent.click(screen.getByRole("button", { name: "What sold the most in the last 30 days?" }));
    expect(await screen.findByText("Flour sells fastest.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "What Ask Stavoz did" })).toBeNull();
  });
});
