import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

const card = (number: string) => screen.getByRole("region", { name: `Order ${number}` });

describe("orders", () => {
  it("packs and ships the demo's Shopify order, taking its stock out as Sold", async () => {
    renderApp(<App />, { route: "/orders" });
    expect(screen.getByRole("heading", { name: "Orders", level: 1 })).toBeInTheDocument();
    expect(within(card("#1043")).getByText("Shopify")).toBeInTheDocument();

    await userEvent.click(within(card("#1043")).getByRole("button", { name: "Mark packed" }));
    await userEvent.click(screen.getByRole("tab", { name: /Packed/ }));
    await userEvent.click(within(card("#1043")).getByRole("button", { name: "Ship" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Croissant")).toBeInTheDocument(); // 3 in the gift box + 4 on their own
    expect(within(dialog).getByText("−7 pcs")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Sent with")).toHaveValue("Canada Post");
    await userEvent.type(within(dialog).getByLabelText(/Tracking number/), "CP123");
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark shipped" }));
    expect(screen.getByRole("status")).toHaveTextContent("Order #1043 shipped.");

    await userEvent.click(screen.getByRole("tab", { name: /On the way/ }));
    expect(within(card("#1043")).getAllByText(/CP123/).length).toBeGreaterThan(0);
    expect(within(card("#1043")).getByRole("link", { name: /Track parcel/ })).toHaveAttribute("href", expect.stringContaining("canadapost"));
  });

  it("shows how a Shopify order is delivered and paid, and a pickup order is picked up instead of shipped", async () => {
    renderApp(<App />, { route: "/orders" });
    expect(within(card("#1043")).getByText("Standard shipping")).toBeInTheDocument();
    expect(within(card("#1043")).getByText("Paid · Card")).toBeInTheDocument();
    const pickup = card("#1044");
    expect(within(pickup).getByText("Store pickup")).toBeInTheDocument();
    expect(within(pickup).getByText("Cash on delivery")).toBeInTheDocument();
    expect(within(pickup).getByText(/Mark packed also sets it Ready for pickup in Shopify/)).toBeInTheDocument();

    await userEvent.click(within(pickup).getByRole("button", { name: "Mark paid" }));
    expect(within(card("#1044")).getByText("Paid · Cash on delivery")).toBeInTheDocument();
    expect(within(card("#1044")).queryByRole("button", { name: "Mark paid" })).not.toBeInTheDocument();
    expect(within(card("#1043")).queryByRole("button", { name: "Mark paid" })).not.toBeInTheDocument(); // already paid
    await userEvent.click(within(card("#1044")).getByRole("button", { name: "Mark packed" }));
    await userEvent.click(screen.getByRole("tab", { name: /Packed/ }));
    expect(within(card("#1044")).getByText("Ready for pickup")).toBeInTheDocument();
    expect(within(card("#1044")).queryByRole("button", { name: "Ship" })).not.toBeInTheDocument();
    await userEvent.click(within(card("#1044")).getByRole("button", { name: "Picked up" }));
    expect(screen.getByRole("status")).toHaveTextContent("Order #1044 is picked up.");
    await userEvent.click(screen.getByRole("tab", { name: /Delivered/ }));
    expect(within(card("#1044")).getAllByText("Picked up").length).toBeGreaterThan(0);
  });

  it("shows where to pick each item of an order to pack, in walking order", () => {
    renderApp(<App />, { route: "/orders" });
    const order = card("#1043");
    const tags = within(order).getAllByText(/^Pick from/, { exact: false });
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag.parentElement!.textContent).toBe("Pick from Front counter");
  });

  it("takes a new order and holds its stock", async () => {
    renderApp(<App />, { route: "/orders" });
    await userEvent.click(screen.getByRole("button", { name: "New order" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add order" }));
    expect(within(dialog).getByText("Who is the order for?")).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText("Customer"), "Lena");
    await userEvent.selectOptions(within(dialog).getByLabelText("Product 1"), "Croissant");
    expect(within(dialog).getByLabelText("Price each 1")).toHaveValue(3.75);
    await userEvent.click(within(dialog).getByRole("button", { name: "Add order" }));
    expect(screen.getByRole("status")).toHaveTextContent("Order 1013 for Lena is ready to pack.");
    expect(within(card("1013")).getByText(/Lena/)).toBeInTheDocument();
  });

  it("follows a shipped order until it's delivered, step by step", async () => {
    renderApp(<App />, { route: "/orders" });
    await userEvent.click(screen.getByRole("tab", { name: /On the way/ }));
    const parcel = card("#1041");
    expect(within(parcel).getByText("In transit")).toBeInTheDocument(); // the last step says where it is
    await userEvent.click(within(parcel).getByText("Show history"));
    expect(within(parcel).getByText("In transit · Toronto ON")).toBeInTheDocument();
    await userEvent.click(within(parcel).getByRole("button", { name: "Mark delivered" }));
    expect(screen.getByRole("status")).toHaveTextContent("Order #1041 is marked delivered.");
    await userEvent.click(screen.getByRole("tab", { name: /Delivered/ }));
    expect(screen.getAllByRole("region", { name: /^Order / }).map((c) => c.getAttribute("aria-label"))).toEqual(["Order #1041", "Order #1038"]);
    expect(within(card("#1041")).getByRole("list", { name: "Progress" })).toHaveTextContent(/Delivered \(done\)/);
  });

  it("puts returned items back in stock", async () => {
    renderApp(<App />, { route: "/orders" });
    await userEvent.click(screen.getByRole("tab", { name: /On the way/ }));
    await userEvent.click(within(card("#1041")).getByRole("button", { name: "Return items" }));
    const dialog = screen.getByRole("dialog");
    const qty = within(dialog).getByLabelText("How many Pastry gift box, 6 pieces came back");
    await userEvent.clear(qty);
    await userEvent.type(qty, "1");
    expect(within(dialog).getByText("$24.00")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Put back in stock" }));
    expect(screen.getByRole("status")).toHaveTextContent("1 item from order #1041 went back in stock.");
    expect(within(card("#1041")).getByText(/1 returned/, { selector: "p" })).toBeInTheDocument();
  });

  it("shows stock held for orders on the product page", () => {
    renderApp(<App />, { route: "/products/BKD-0006" });
    const onHand = within(screen.getByRole("region", { name: "Key numbers" })).getByText("On hand").parentElement!.textContent;
    expect(onHand).toMatch(/1 available · 19 held for orders/);
  });
});

describe("sales reports", () => {
  it("shows sales by channel, best sellers and stock that isn't moving", () => {
    renderApp(<App />, { route: "/reports" });
    const channels = screen.getByRole("region", { name: "Sales by channel" });
    expect(within(channels).getByText(/^In store/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Best sellers" })).getAllByText(/\$/).length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: "Not moving" })).toBeInTheDocument();
  });
});

describe("orders on a bigger screen", () => {
  const wide = (on: boolean) =>
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("min-width: 768px"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem("stavoz.view.orders");
  });

  it("opens in List with every order together, and a row opens the full card", async () => {
    wide(true);
    renderApp(<App />, { route: "/orders" });
    expect(screen.getByRole("tab", { name: /All/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Order #1043" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Order #1038" })).toBeInTheDocument(); // delivered ones too
    expect(screen.queryByRole("region", { name: "Order #1043" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Order #1043" }));
    expect(within(card("#1043")).getByText("Show history")).toBeInTheDocument();
  });

  it("finds orders by customer or product, and by date", async () => {
    wide(true);
    renderApp(<App />, { route: "/orders" });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "okafor");
    expect(screen.getByRole("button", { name: "Order #1044" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Order #1043" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /All/ })).toHaveTextContent("1");
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Dates" }), "today");
    expect(screen.queryByRole("button", { name: "Order #1038" })).not.toBeInTheDocument(); // yesterday's
    expect(screen.getByRole("button", { name: "Order #1043" })).toBeInTheDocument();
  });

  it("marks ticked orders packed together", async () => {
    wide(true);
    renderApp(<App />, { route: "/orders" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Tick order #1043" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Tick order #1044" }));
    const bar = screen.getByRole("region", { name: "Ticked orders" });
    expect(within(bar).getByText("2 ticked")).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: /Print 2 packing slips/ })).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Mark 2 packed" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 orders are packed.");
    expect(screen.queryByRole("region", { name: "Ticked orders" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /To pack/ })).toHaveTextContent("0");
  });

  it("keeps Cards on a phone, with no switch", () => {
    wide(false);
    renderApp(<App />, { route: "/orders" });
    expect(card("#1043")).toBeInTheDocument();
  });
});

describe("filters", () => {
  it("works out date ranges", async () => {
    const { rangeDays, inRange, matches } = await import("../lib/listView");
    expect(rangeDays("7", "2026-12-09")).toEqual({ from: "2026-12-03", to: "2026-12-09" });
    expect(rangeDays("lastMonth", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(rangeDays("month", "2026-12-09")).toEqual({ from: "2026-12-01", to: "2026-12-09" });
    expect(inRange("2026-12-02T10:00", rangeDays("7", "2026-12-09"))).toBe(false);
    expect(inRange(undefined, rangeDays("any"))).toBe(true);
    expect(matches("priya crois", "#1043", "Priya Raman", "Croissant")).toBe(true);
    expect(matches("priya bagel", "#1043", "Priya Raman", "Croissant")).toBe(false);
  });
});
