import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("editing and deleting products from the list", () => {
  it("edits a product from its row", async () => {
    renderApp(<App />, { route: "/products" });
    const row = screen.getAllByRole("row")[1];
    const name = within(row).getAllByRole("button")[0].textContent!;
    await userEvent.click(within(row).getByRole("button", { name: `Edit ${name}` }));
    const dialog = screen.getByRole("dialog");
    const field = within(dialog).getByLabelText(/^Product name/);
    await userEvent.clear(field);
    await userEvent.type(field, "Renamed flour");
    await userEvent.click(within(dialog).getByRole("button", { name: /Save changes/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renamed flour" })).toBeInTheDocument();
  });

  it("deletes a product from its row after asking, with Undo", async () => {
    renderApp(<App />, { route: "/products" });
    const row = screen.getAllByRole("row")[1];
    const name = within(row).getAllByRole("button")[0].textContent!;
    await userEvent.click(within(row).getByRole("button", { name: `Delete ${name}` }));
    const dialog = screen.getByRole("dialog", { name: `Delete ${name}?` });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete product" }));
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});

describe("deleting several products at once", () => {
  it("ticks products, deletes them together after asking, and one Undo brings them all back", async () => {
    renderApp(<App />, { route: "/products" });
    const rows = screen.getAllByRole("row").slice(1, 4);
    const names = rows.map((r) => within(r).getAllByRole("button")[0].textContent!);
    for (const name of names) await userEvent.click(screen.getByRole("checkbox", { name: `Tick ${name}` }));
    const bar = screen.getByRole("region", { name: "Ticked products" });
    expect(bar).toHaveTextContent("3 ticked");
    await userEvent.click(within(bar).getByRole("button", { name: "Delete 3" }));
    const dialog = screen.getByRole("dialog", { name: "Delete 3 products?" });
    expect(dialog).toHaveTextContent(names[0]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete 3 products" }));
    for (const name of names) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ticked products" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    for (const name of names) expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });

  it("ticks the whole page, then every product that matches", async () => {
    renderApp(<App />, { route: "/products" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Tick the products on this page" }));
    const bar = screen.getByRole("region", { name: "Ticked products" });
    expect(bar).toHaveTextContent("10 ticked");
    const all = within(bar).getByRole("button", { name: /^Tick all \d+/ });
    const total = Number(all.textContent!.match(/\d+/)![0]);
    await userEvent.click(all);
    expect(bar).toHaveTextContent(`${total} ticked`);
    await userEvent.click(within(bar).getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: "Ticked products" })).not.toBeInTheDocument();
  });
});

describe("recently deleted", () => {
  it("keeps a deleted product to put back later, or delete for good", async () => {
    renderApp(<App />, { route: "/products" });
    const rows = screen.getAllByRole("row").slice(1, 3);
    const [first, second] = rows.map((r) => within(r).getAllByRole("button")[0].textContent!);
    for (const name of [first, second]) {
      await userEvent.click(screen.getByRole("button", { name: `Delete ${name}` }));
      await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete product" }));
    }
    const status = screen.getByLabelText("Status");
    await userEvent.selectOptions(status, "Recently deleted (2)");
    const view = screen.getByRole("region", { name: "Recently deleted" });
    expect(screen.queryByRole("table")).not.toBeInTheDocument(); // hidden: not shown, or read out
    expect(within(view).getByText(first)).toBeInTheDocument();
    expect(within(view).getAllByText(/deleted today by .* · (30|29) days left/).length).toBe(2);

    await userEvent.click(within(view).getByRole("button", { name: `Restore ${first}` }));
    expect(within(view).getByRole("status")).toHaveTextContent(`${first} is back in your products.`);
    await userEvent.click(within(view).getByRole("button", { name: `Delete ${second} for good` }));
    await userEvent.click(within(view).getByRole("button", { name: `Yes, delete ${second} for good` }));
    expect(within(view).getByText("Nothing deleted in the last 30 days.")).toBeInTheDocument();
    await userEvent.click(within(view).getByRole("button", { name: "All products" }));

    expect(screen.getByRole("button", { name: first })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: second })).not.toBeInTheDocument();
    expect(within(screen.getByLabelText("Status")).queryByRole("option", { name: /Recently deleted/ })).not.toBeInTheDocument();
  });
});

describe("editing and deleting locations", () => {
  it("renames a location, and its products move with it", async () => {
    renderApp(<App />, { route: "/locations" });
    const first = screen.getAllByRole("heading", { level: 2 })[0].textContent!;
    await userEvent.click(screen.getByRole("button", { name: `Edit ${first}` }));
    const dialog = screen.getByRole("dialog", { name: "Edit location" });
    const field = within(dialog).getByLabelText("Location name");
    await userEvent.clear(field);
    await userEvent.type(field, "Back shelves");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("status")).toHaveTextContent(`Renamed ${first} to Back shelves`);
    expect(screen.getByRole("heading", { name: "Back shelves" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: first })).not.toBeInTheDocument();
    const card = screen.getByRole("region", { name: "Back shelves" });
    expect(within(card).getByText("Products").nextSibling?.textContent).not.toBe("0");
  });

  it("won't rename to a name that's taken", async () => {
    renderApp(<App />, { route: "/locations" });
    const [first, second] = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent!);
    await userEvent.click(screen.getByRole("button", { name: `Edit ${first}` }));
    const dialog = screen.getByRole("dialog", { name: "Edit location" });
    const field = within(dialog).getByLabelText("Location name");
    await userEvent.clear(field);
    await userEvent.type(field, second.toLowerCase());
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByText(`${second} already exists.`)).toBeInTheDocument();
  });

  it("moves a location's products elsewhere before deleting it", async () => {
    renderApp(<App />, { route: "/locations" });
    const [first, second] = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent!);
    await userEvent.click(screen.getByRole("button", { name: `Delete ${first}` }));
    const dialog = screen.getByRole("dialog", { name: `Delete ${first}?` });
    expect(within(dialog).getByLabelText("Move products to")).toHaveValue(second);
    await userEvent.click(within(dialog).getByRole("button", { name: "Move products and delete" }));
    expect(screen.queryByRole("heading", { name: first })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(`Deleted ${first}. Its products are now in ${second}.`);
  });
});

describe("reports", () => {
  it("shows stock value by category (moved from the dashboard)", () => {
    renderApp(<App />, { route: "/reports" });
    expect(screen.getByRole("heading", { name: "Stock value by category" })).toBeInTheDocument();
  });
});

describe("stock movements: pages and dates", () => {
  it("shows 10 rows a page, more on request, and pages through", async () => {
    renderApp(<App />, { route: "/movements" });
    const pager = screen.getByRole("navigation", { name: "Pages" }).parentElement!;
    expect(within(pager).getByText(/^Showing 1–10 of \d+$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(within(pager).getByText(/^Showing 11–20 of \d+$/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Rows per page"), "25");
    expect(within(pager).getByText(/^Showing 1–25 of \d+$/)).toBeInTheDocument();
  });

  it("filters by date", async () => {
    renderApp(<App />, { route: "/movements" });
    const pager = screen.getByRole("navigation", { name: "Pages" }).parentElement!;
    const all = Number(within(pager).getByText(/^Showing/).textContent!.match(/of (\d+)/)![1]);
    await userEvent.selectOptions(screen.getByLabelText("Date"), "yesterday");
    const yesterday = Number(within(pager).getByText(/^Showing/).textContent!.match(/of (\d+)/)?.[1] ?? 0);
    expect(yesterday).toBeGreaterThan(0);
    expect(yesterday).toBeLessThan(all);
    expect(screen.getAllByRole("region").every((r) => r.getAttribute("aria-label") === "Yesterday" || r.getAttribute("aria-label") === "Summary")).toBe(true);

    await userEvent.selectOptions(screen.getByLabelText("Date"), "custom");
    expect(screen.getByLabelText("From")).toBeInTheDocument();
    expect(screen.getByLabelText("to")).toBeInTheDocument();
  });
});

describe("reports layout", () => {
  it("warns about out-of-stock items and switches Top items between used and wasted", async () => {
    renderApp(<App />, { route: "/reports" });
    expect(screen.getByText(/items? (is|are) out of stock\./)).toBeInTheDocument();
    const top = screen.getByRole("region", { name: "Top items" });
    expect(within(top).getByText("Used in production or sold, by value")).toBeInTheDocument();
    await userEvent.click(within(top).getByRole("button", { name: "Wasted" }));
    expect(within(top).getByText("Damaged or expired, by value")).toBeInTheDocument();
    expect(within(top).getByRole("button", { name: "Wasted" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("phone More tab", () => {
  it("opens Stock movements, Locations and Settings from More", async () => {
    renderApp(<App />, { route: "/reports" });
    const bar = screen.getByRole("navigation", { name: "App" });
    await userEvent.click(within(bar).getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "More" });
    expect(within(sheet).getByRole("button", { name: /Settings/ })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /Locations/ }));
    expect(screen.queryByRole("dialog", { name: "More" })).not.toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "More" })).toHaveAttribute("aria-current", "page");
  });
});

describe("settings tabs", () => {
  it("splits Settings into tabs, each with its own address", async () => {
    renderApp(<App />, { route: "/settings" });
    expect(screen.getByRole("tab", { name: "Business" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "Business" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Suppliers" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Suppliers" }));
    expect(screen.getByRole("region", { name: "Suppliers" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Connected apps" }));
    expect(screen.getByRole("region", { name: "Shopify" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "QuickBooks" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Account" }));
    expect(screen.getByRole("region", { name: "Team" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Suppliers" })).not.toBeInTheDocument();
  });

  it("opens one connected app at a time", async () => {
    renderApp(<App />, { route: "/settings/apps" });
    const shopify = screen.getByRole("button", { name: /^Shopify/ });
    const square = screen.getByRole("button", { name: /^Square/ });
    expect(shopify).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(shopify);
    expect(shopify).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(square);
    expect(square).toHaveAttribute("aria-expanded", "true");
    expect(shopify).toHaveAttribute("aria-expanded", "false");
  });

  it("sends old links to where things moved", () => {
    renderApp(<App />, { route: "/settings/account#plan" });
    expect(screen.getByRole("tab", { name: "Plan" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "Free and Pro" })).toBeInTheDocument();
  });
});
