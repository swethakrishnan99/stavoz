import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("pricing, help and privacy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows both plans, Pro's price and the free trial", () => {
    renderApp(<App />, { route: "/pricing", mode: null });
    expect(screen.getByRole("heading", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByText("Up to 500 products")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Pro" })).toHaveTextContent("CA$19 a month");
    expect(screen.getByRole("region", { name: "Pro" })).toHaveTextContent("14 days free");
    expect(screen.getByText("More than 3 people on the team")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start free, then try Pro" })).toBeInTheDocument();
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
