import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

// These tests are about paid plans, which start once the free beta is over
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-05-01T12:00:00Z") }));
afterEach(() => vi.useRealTimers());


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

describe("pricing during the free beta", () => {
  beforeEach(() => vi.setSystemTime(new Date("2026-12-10T12:00:00Z")));

  it("says Pro is free until April 1 and what it costs after", () => {
    renderApp(<App />, { route: "/pricing" });
    const main = screen.getByRole("main");
    expect(main).toHaveTextContent("Free beta: every Pro feature is free until April 1, 2027. No card needed.");
    expect(main).toHaveTextContent("CA$19 a month after the beta");
    expect(main).toHaveTextContent("What happens when the beta ends?");
    expect(screen.getByRole("button", { name: "Join the free beta" })).toBeInTheDocument();
  });
});
