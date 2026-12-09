import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import BuyLabel from "./BuyLabel";
import { InventoryContext, useInventory } from "../state/inventoryContext";
import { AuthContext, type Auth } from "../state/authContext";
import { renderApp } from "../test/render";
import { addressGaps, arrival, guessAddress, rateTags, shippingDifference } from "../lib/shippingApi";
import type { SalesOrder } from "../types";

describe("shipping label helpers in the app", () => {
  it("reads an address from one line, for older orders", () => {
    expect(guessAddress("88 Queen St E, Toronto ON M5C 1S6", "Priya")).toEqual({ name: "Priya", street1: "88 Queen St E", city: "Toronto", state: "ON", zip: "M5C 1S6", country: "CA" });
    expect(guessAddress("12 Elm Ave, Unit 4, Buffalo NY 14201", "Sam")).toMatchObject({ street2: "Unit 4", city: "Buffalo", state: "NY", zip: "14201", country: "US" });
    expect(addressGaps(guessAddress("somewhere", "Sam"))).toEqual(["city", "province", "postal code"]);
  });

  it("marks the cheapest rate, and the fastest when it's another one", () => {
    const r = (id: string, price: number, days?: number) => ({ id, carrier: "C", service: "S", price, currency: "CAD", days });
    expect(rateTags([r("a", 10, 3), r("b", 12, 1), r("c", 14, 1)])).toEqual({ a: "Cheapest", b: "Fastest" });
    expect(rateTags([r("a", 10, 1), r("b", 12, 2)])).toEqual({ a: "Cheapest" });
    expect(arrival({ days: 2, arrives: "2026-12-10" })).toBe("Arrives Thu, Dec 10 · 2 business days");
    expect(arrival({ days: 1 })).toBe("next day");
    expect(shippingDifference(10, 7.68)).toBe("$2.32 left over");
    expect(shippingDifference(10, 11.2)).toBe("$1.20 more than they paid");
  });
});

describe("buying a label from the Ship window", () => {
  afterEach(() => vi.unstubAllGlobals());
  const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
  const auth = { status: "signedIn", enabled: true, user: null, accessToken: async () => "tok" } as unknown as Auth;

  /** The demo, as if it were saved to the cloud with a ship-from address */
  function Signed({ children }: { children: ReactNode }) {
    const inv = useInventory();
    const business = { ...inv.business, shipFrom: { name: "Green Water Aquatic", street1: "30 Meadowglen Pl", city: "Scarborough", state: "ON", zip: "M1G 0A6", country: "CA" } };
    return <InventoryContext.Provider value={{ ...inv, business, cloud: { ...inv.cloud, businessId: BIZ } }}>{children}</InventoryContext.Provider>;
  }

  it("gets rates for the box, buys the one picked, and ships the order", async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const reply = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
      if (url === "/api/shipping/rates") {
        expect(body).toMatchObject({ businessId: BIZ, to: { street1: "88 Queen St E", zip: "M5C 1S6" }, parcel: { length: 20, width: 15, height: 10, weight: 0.6 }, reference: "#1043" });
        return reply({ shipment: "shp_1", mode: "live", rates: [{ id: "rate_1", carrier: "Canada Post", service: "Expedited Parcel", price: 12.84, currency: "CAD", days: 2 }, { id: "rate_2", carrier: "Canada Post", service: "Priority", price: 24.1, currency: "CAD", days: 1 }] });
      }
      if (url === "/api/shipping/buy") {
        expect(body).toEqual({ businessId: BIZ, shipment: "shp_1", rate: "rate_2" });
        return reply({ mode: "live", label: { shipment: "shp_1", carrier: "Canada Post", service: "Priority", tracking: "7023 1056", cost: 24.1, currency: "CAD", url: "https://easypost-files.s3.amazonaws.com/a.png" } });
      }
      return new Response("nope", { status: 500 });
    });
    vi.stubGlobal("fetch", fetch);
    const shipped = vi.fn();
    let order: SalesOrder | undefined;
    function Grab() {
      order = useInventory().sales.find((o) => o.number === "#1043");
      return null;
    }
    renderApp(
      <AuthContext.Provider value={auth}>
        <Signed>
          <Grab />
          <Holder onShipped={shipped} />
        </Signed>
      </AuthContext.Provider>
    );

    function Holder({ onShipped }: { onShipped: (s: unknown) => void }) {
      const inv = useInventory();
      const o = inv.sales.find((x) => x.number === "#1043")!;
      return <BuyLabel order={{ ...o, channel: "Shopify", externalId: "5814793224359" }} onDone={() => {}} onClose={() => {}} onManual={() => {}} onShipped={onShipped} />;
    }

    expect(screen.getByText(/88 Queen St E/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText("Weight"), "0.6");
    await userEvent.click(screen.getByRole("button", { name: "Get rates" }));
    const rates = await screen.findByRole("group", { name: "Pick a rate" });
    expect(within(rates).getByText("Cheapest")).toBeInTheDocument();
    expect(within(rates).getByText("Fastest")).toBeInTheDocument();
    await userEvent.click(within(rates).getByRole("radio", { name: /Priority/ }));
    await userEvent.click(screen.getByRole("button", { name: "Buy label · $24.10" }));

    expect(await screen.findByText("Label ready to print")).toBeInTheDocument();
    expect(screen.getByText("7023 1056")).toBeInTheDocument();
    expect(shipped).toHaveBeenCalledWith({ carrier: "Canada Post", tracking: "7023 1056", notify: true });
    expect(order).toMatchObject({ status: "shipped", carrier: "Canada Post", tracking: "7023 1056", label: { cost: 24.1, shipment: "shp_1" } });
  });
});

describe("Settings → Shipping labels", () => {
  afterEach(() => vi.unstubAllGlobals());
  const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
  const auth = { status: "signedIn", enabled: true, user: null, accessToken: async () => "tok" } as unknown as Auth;
  function Signed({ children }: { children: ReactNode }) {
    const inv = useInventory();
    return <InventoryContext.Provider value={{ ...inv, cloud: { ...inv.cloud, businessId: BIZ } }}>{children}</InventoryContext.Provider>;
  }

  it("connects EasyPost with a key, then asks where parcels leave from", async () => {
    let connected = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const reply = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
        if (url === "/api/shipping/status") return reply(connected ? { connected: true, mode: "test" } : { connected: false });
        if (url === "/api/shipping/connect") {
          expect(JSON.parse(String(init!.body))).toEqual({ businessId: BIZ, apiKey: "EZTK1234567890abcdef" });
          connected = true;
          return reply({ connected: true, mode: "test" });
        }
        return new Response("nope", { status: 500 });
      })
    );
    const { default: ShippingLabelsCard } = await import("./ShippingLabelsCard");
    renderApp(
      <AuthContext.Provider value={auth}>
        <Signed>
          <ShippingLabelsCard />
        </Signed>
      </AuthContext.Provider>
    );
    await userEvent.type(await screen.findByLabelText("EasyPost API key"), "EZTK1234567890abcdef");
    await userEvent.click(screen.getByRole("button", { name: "Connect EasyPost" }));
    expect(await screen.findByText(/Test key: labels are free samples/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ship from" })).toBeInTheDocument();
    expect(screen.getByText(/Needs a .*street.* before you can buy labels/)).toBeInTheDocument();
    expect(screen.getByText("Small box")).toBeInTheDocument();
  });
});
