import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("pricing, help and privacy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the free plan and joins the Pro waiting list", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    renderApp(<App />, { route: "/pricing", mode: null });
    expect(screen.getByRole("heading", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByText("Up to 500 products")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Notify me" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an email address");
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Tell me when Pro is ready"), "Owner@Bakery.ca");
    await userEvent.click(screen.getByRole("button", { name: "Notify me" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("You're on the list."));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toMatch(/\/rest\/v1\/pro_waitlist$/);
    expect(JSON.parse(init.body)).toEqual({ email: "owner@bakery.ca" });
  });

  it("counts an email already on the list as done", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 409 })));
    renderApp(<App />, { route: "/pricing", mode: null });
    await userEvent.type(screen.getByLabelText("Tell me when Pro is ready"), "a@b.co");
    await userEvent.click(screen.getByRole("button", { name: "Notify me" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("You're on the list."));
  });

  it("searches the help topics", async () => {
    renderApp(<App />, { route: "/help", mode: null });
    expect(screen.getByRole("region", { name: "Recipes" })).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search help" }), "backup");
    expect(screen.queryByRole("region", { name: "Recipes" })).not.toBeInTheDocument();
    expect(screen.getByText("How do I back up or export my data?")).toBeInTheDocument();
  });

  it("shows the terms of service", () => {
    renderApp(<App />, { route: "/terms" });
    expect(screen.getByRole("heading", { name: "Terms of service" })).toBeInTheDocument();
    expect(screen.getByText(/governed by the laws of Ontario/)).toBeInTheDocument();
  });

  it("shows the privacy policy, even inside the app", () => {
    renderApp(<App />, { route: "/privacy" });
    expect(screen.getByRole("heading", { name: "Privacy policy" })).toBeInTheDocument();
    expect(screen.getByText(/no tracking cookies/)).toBeInTheDocument();
  });
});
