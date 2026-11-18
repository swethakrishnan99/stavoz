import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import App from "../App";
import QuickBooksCard from "./QuickBooksCard";
import { renderApp } from "../test/render";
import { setConnectResultFrom } from "../lib/connectResult";
import { InventoryContext, useInventory } from "../state/inventoryContext";
import { AuthContext, type Auth } from "../state/authContext";
import { quickbooksStatus } from "../lib/quickbooksApi";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The demo, as if it were saved to the cloud and signed in */
function SignedIn({ children }: { children: ReactNode }) {
  const inv = useInventory();
  const auth = { status: "in", enabled: true, user: null, accessToken: async () => "tok" } as unknown as Auth;
  return (
    <AuthContext.Provider value={auth}>
      <InventoryContext.Provider value={{ ...inv, cloud: { ...inv.cloud, businessId: "biz" } }}>{children}</InventoryContext.Provider>
    </AuthContext.Provider>
  );
}

const connected = {
  configured: true,
  connected: true,
  companyName: "Maple Street Bakery Ltd",
  connectedAt: "2026-11-18T12:00:00Z",
  lastSyncAt: "2026-11-18T13:00:00Z",
  lastError: null,
  settings: { since: "2026-11-18", bills: true, channels: ["Manual"], billAccount: "4", incomeAccount: "2", refundAccount: "7" },
  sent: { bills: 3, sales: 1, refunds: 1 },
  failed: ["Order #1002 for Bo: A tax code is required"],
  waiting: 2,
};

describe("QuickBooks in Settings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks to save the business to the cloud first, and shows what happened on Intuit's page", () => {
    setConnectResultFrom("?quickbooks=taken");
    renderApp(<App />, { route: "/settings?quickbooks=taken" });
    expect(screen.getByRole("region", { name: "QuickBooks" })).toHaveTextContent("Sign in and save your business to the cloud first");
    expect(screen.getByText(/already connected to another Stavoz business/)).toBeInTheDocument();
  });

  it("opens Intuit's page to connect", async () => {
    const fetch = vi.fn(async (url: string) => reply(url.endsWith("status") ? { configured: true, connected: false } : { url: "https://appcenter.intuit.com/connect/oauth2?x=1" }));
    vi.stubGlobal("fetch", fetch);
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    renderApp(
      <SignedIn>
        <QuickBooksCard />
      </SignedIn>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Connect QuickBooks" }));
    expect(fetch).toHaveBeenCalledWith("/api/quickbooks/connect", expect.objectContaining({ body: JSON.stringify({ businessId: "biz" }) }));
    expect(assign).toHaveBeenCalledWith("https://appcenter.intuit.com/connect/oauth2?x=1");
  });

  it("shows what was sent and turned down, and saves new settings", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        calls.push({ url, body });
        if (url.endsWith("options")) return reply({ accounts: [{ id: "2", name: "Sales of Product Income", type: "Income" }, { id: "4", name: "Inventory Asset", type: "Other Current Asset" }, { id: "9", name: "Bank fees", type: "Expense" }, { id: "7", name: "Chequing", type: "Bank" }, { id: "8", name: "Business Visa", type: "Credit Card" }], taxCodes: [{ id: "5", name: "HST ON" }] });
        if (url.endsWith("settings")) return reply({ settings: body.settings });
        return reply(connected);
      }),
    );
    renderApp(
      <SignedIn>
        <QuickBooksCard />
      </SignedIn>,
    );
    const card = await screen.findByRole("region", { name: "QuickBooks" });
    expect(await within(card).findByText(/Maple Street Bakery Ltd/)).toBeInTheDocument();
    expect(card).toHaveTextContent("Sent 3 bills, 1 sale and 1 refund");
    expect(card).toHaveTextContent("2 waiting");
    expect(card).toHaveTextContent("Sending received supplier deliveries and orders entered in Stavoz from Nov 18, 2026");
    expect(card).toHaveTextContent("Order #1002 for Bo: A tax code is required");

    await userEvent.click(within(card).getByRole("button", { name: "Change settings" }));
    await userEvent.selectOptions(await within(card).findByLabelText("Tax code on sales"), "HST ON");
    await userEvent.click(within(card).getByLabelText("Shopify orders, as sales receipts"));
    expect(within(within(card).getByLabelText("Refunds are paid from")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose an account", "Chequing", "Business Visa"]);
    await userEvent.selectOptions(within(card).getByLabelText("Refunds are paid from"), "Business Visa");
    await userEvent.click(within(card).getByRole("button", { name: "Save settings" }));
    expect(calls.find((c) => c.url.endsWith("settings"))!.body).toEqual({ businessId: "biz", settings: { ...connected.settings, channels: ["Manual", "Shopify"], salesTax: "5", refundAccount: "8" } });
    expect(await within(card).findByText("Settings saved.")).toBeInTheDocument();
  });

  it("treats a missing server as not set up", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "Content-Type": "text/html" } })));
    expect(await quickbooksStatus("b", "t")).toEqual({ configured: false });
  });
});
