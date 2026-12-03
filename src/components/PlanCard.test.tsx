import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import App from "../App";
import PlanCard from "./PlanCard";
import { renderApp } from "../test/render";
import { InventoryContext, useInventory } from "../state/inventoryContext";
import { AuthContext, type Auth } from "../state/authContext";
import { PlanContext, FREE_LIMITS, type Plan } from "../state/planContext";
import PlanProvider from "../state/PlanProvider";
import { productLimitMessage, teamLimitMessage } from "../lib/plans";
import type { PlanStatus } from "../lib/billingApi";

// These tests are about paid plans, which start once the free beta is over
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-05-01T12:00:00Z") }));
afterEach(() => vi.useRealTimers());


const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const free: PlanStatus = { pro: false, canTrial: true, payWith: "stripe", owner: true, prices: { currency: "CAD", month: 19, year: 190 }, limits: FREE_LIMITS };

/** The bakery as an own business saved to the cloud, signed in, with the plan from the (pretend) server */
function OwnBusiness({ children }: { children: ReactNode }) {
  const inv = useInventory();
  const auth = { status: "signedIn", enabled: true, user: null, accessToken: async () => "tok" } as unknown as Auth;
  return (
    <AuthContext.Provider value={auth}>
      <InventoryContext.Provider value={{ ...inv, mode: "own", cloud: { ...inv.cloud, linked: true, businessId: "biz" } }}>
        <PlanProvider businessId="biz" demo={false}>
          {children}
        </PlanProvider>
      </InventoryContext.Provider>
    </AuthContext.Provider>
  );
}

describe("the plan", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("on Free, the owner starts a 14-day trial, yearly or monthly, by card", async () => {
    const fetch = vi.fn(async (url: string) => reply(url.endsWith("status") ? free : { url: "https://checkout.stripe.com/c/pay/cs_1" }));
    vi.stubGlobal("fetch", fetch);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderApp(
      <OwnBusiness>
        <PlanCard />
      </OwnBusiness>,
    );
    const card = screen.getByRole("region", { name: "Plan" });
    expect(await within(card).findByText("CA$190 a year · 2 months free")).toBeInTheDocument();
    expect(card).toHaveTextContent("More than 500 products");
    await userEvent.click(within(card).getByText("Monthly"));
    await userEvent.click(within(card).getByRole("button", { name: "Start 14-day free trial" }));
    expect(fetch).toHaveBeenCalledWith("/api/billing/checkout", expect.objectContaining({ body: JSON.stringify({ businessId: "biz", interval: "month" }) }));
    expect(open).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_1", "_top");
  });

  it("on Pro, says until when, and opens Stripe to change or cancel", async () => {
    const pro: PlanStatus = { ...free, pro: true, source: "stripe", status: "trialing", trialEndsAt: "2026-12-02T12:00:00Z", interval: "year", canTrial: false };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => reply(url.endsWith("status") ? pro : { url: "https://billing.stripe.com/p/session/1" })));
    vi.spyOn(window, "open").mockImplementation(() => null);
    renderApp(
      <OwnBusiness>
        <PlanCard />
      </OwnBusiness>,
    );
    const card = screen.getByRole("region", { name: "Plan" });
    expect(await within(card).findByText(/free trial until December 2, 2026/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Change plan, card or cancel" }));
    expect(window.open).toHaveBeenCalledWith("https://billing.stripe.com/p/session/1", "_top");
  });

  it("only the owner chooses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ...free, owner: false })));
    renderApp(
      <OwnBusiness>
        <PlanCard />
      </OwnBusiness>,
    );
    expect(await screen.findByText("Ask the business's owner to start Pro.")).toBeInTheDocument();
  });

  it("on Free, hides when to order and points to Pro", () => {
    const freePlan: Plan = { pro: false, status: free, loading: false, limits: FREE_LIMITS, refresh: async () => {} };
    renderApp(
      <PlanContext.Provider value={freePlan}>
        <App />
      </PlanContext.Provider>,
    );
    const panel = screen.getAllByRole("region", { name: "Needs reordering" }).find((p) => p.querySelector("#low-h"))!;
    expect(panel).toHaveTextContent("see when to order each item");
    expect(panel.textContent).not.toMatch(/Order \d+ \w+ (today|by )/);
  });

  it("says when Free's limits are reached", () => {
    expect(productLimitMessage(false, 500, 498, 5)).toBe("Free covers 500 products, so there's room for 2 more. Start Pro in Settings → Account → Plan for more.");
    expect(productLimitMessage(false, 500, 500, 1)).toContain("and that's all used");
    expect(productLimitMessage(true, 500, 900, 50)).toBeNull();
    expect(productLimitMessage(false, 500, 10, 5)).toBeNull();
    expect(teamLimitMessage(false, 3, 3)).toBe("Free covers 3 people. Start Pro in Settings → Account → Plan to add more.");
    expect(teamLimitMessage(false, 3, 2)).toBeNull();
  });
});

describe("during the free beta", () => {
  beforeEach(() => vi.setSystemTime(new Date("2026-12-10T12:00:00Z")));
  afterEach(() => vi.unstubAllGlobals());

  it("says Pro is free until April 1, with no way to pay, and says what happens after", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ...free, pro: true, beta: "2027-04-01T00:00:00-04:00" })));
    renderApp(
      <OwnBusiness>
        <PlanCard />
      </OwnBusiness>,
    );
    const card = screen.getByRole("region", { name: "Plan" });
    expect(await within(card).findByText(/Pro, free during the beta/)).toBeInTheDocument();
    expect(card).toHaveTextContent("until April 1, 2027");
    expect(card).toHaveTextContent("keep Pro for CA$19 a month (US$19 in Shopify), or stay on the free plan");
    expect(card).toHaveTextContent("of unlimited products");
    expect(within(card).queryByRole("button")).toBeNull();
  });
});
