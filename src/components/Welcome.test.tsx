import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("first run", () => {
  it("offers the demo or your own business, and sets up your own", async () => {
    renderApp(<App />, { mode: null });
    expect(screen.getByRole("heading", { name: "Know what's on your shelves. Reorder before you run out." })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Start free" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your business name.");

    await userEvent.type(screen.getByLabelText("Business name"), "Rosie's Gifts");
    await userEvent.click(screen.getByRole("radio", { name: /Shop or boutique/ }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Back room" }));
    await userEvent.type(screen.getByLabelText("Another location"), "Garage{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 2: just me keeps the menu simple, without Messages
    expect(screen.getByRole("heading", { name: "Who'll use Stavoz?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start using Stavoz" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /Me and my team/ }));
    expect(screen.getByText("Free, no extra charge")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Just me/ }));
    expect(screen.getByText(/Turn on Team Messages in Settings anytime/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start using Stavoz" }));

    expect(screen.getByRole("heading", { name: "Welcome to Rosie's Gifts" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Messages" })).not.toBeInTheDocument();
    expect(screen.queryByText(/demo bakery/)).not.toBeInTheDocument();

    // The first product uses the shop's own categories and locations
    await userEvent.click(screen.getByRole("button", { name: "Add a product" }));
    const dialog = screen.getByRole("dialog", { name: "Add product" });
    expect(within(dialog).getAllByRole("option").map((o) => o.textContent)).toEqual(
      expect.arrayContaining(["Products for sale", "Packaging", "Shop supplies", "Shop floor", "Garage"])
    );
    await userEvent.type(within(dialog).getByPlaceholderText("e.g. Rye flour, 5 kg"), "Scented candle");
    await userEvent.type(dialog.querySelector<HTMLInputElement>('[name="qty"]')!, "12");
    await userEvent.type(dialog.querySelector<HTMLInputElement>('[name="unit"]')!, "pcs");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add product" }));
    expect(screen.getByText(/Added Scented candle \(PRO-0001\)/)).toBeInTheDocument();
  });

  it("opens the demo with a banner", async () => {
    renderApp(<App />, { mode: null });
    await userEvent.click(screen.getByRole("button", { name: "See the demo" }));
    expect(screen.getByText("You're looking at a demo bakery with sample data.")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: /Dashboard|Today/ }).length).toBeGreaterThan(0);
  });

  it("shows the home page at the main address even with the demo saved, and opens it without resetting", async () => {
    renderApp(<App />, { route: "/" });
    expect(screen.getByRole("heading", { name: "Know what's on your shelves. Reorder before you run out." })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open app" }));
    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stavoz home page" }));
    expect(screen.getByRole("button", { name: "See the demo" })).toBeInTheDocument();
  });

  it("goes back to the home page if setup is cancelled", async () => {
    renderApp(<App />, { mode: null });
    await userEvent.click(screen.getByRole("button", { name: "Try it free" }));
    expect(screen.getByRole("heading", { name: "Set up your business" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Cancel|Back/ }));
    expect(screen.getByRole("heading", { name: "Everything a small business needs. Nothing it doesn't." })).toBeInTheDocument();
  });
});

describe("roles", () => {
  it("hides what staff can't do", async () => {
    localStorage.setItem("stocknest:v2:me", JSON.stringify("priya@maplestreetbakery.ca"));
    renderApp(<App />, { route: "/products" });
    expect(screen.queryByRole("button", { name: "Add product" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Reports" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reports" })).not.toBeInTheDocument();
  });

  it("tells staff that Reports is for owners and managers", () => {
    localStorage.setItem("stocknest:v2:me", JSON.stringify("priya@maplestreetbakery.ca"));
    renderApp(<App />, { route: "/reports" });
    expect(screen.getByRole("heading", { name: "Reports is for owners and managers" })).toBeInTheDocument();
  });
});

describe("ordering several items at once", () => {
  it("puts everything from one supplier on one purchase order", async () => {
    renderApp(<App />);
    await userEvent.click(screen.getByRole("button", { name: /^Order by supplier: \d+ items to reorder$/ }));
    const dialog = screen.getByRole("dialog", { name: "Order by supplier" });
    await userEvent.click(within(dialog).getByRole("tab", { name: "Dairyland Foods (2)" }));
    await userEvent.click(within(dialog).getByRole("tab", { name: "PackRight (2)" }));
    expect(dialog).toHaveTextContent(/2 items · about \$\d/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Place order" }));

    const placed = screen.getByRole("dialog", { name: "PO #1046 placed" });
    expect(placed).toHaveTextContent("Cake boxes, 10 in");
    expect(placed).toHaveTextContent("Parchment paper, 100 sheets");
    await userEvent.click(within(placed).getByRole("button", { name: "Done" }));
    expect(screen.getAllByRole("button", { name: /Receive PO #1046/ })).toHaveLength(2);
  });
});

describe("scanning without a camera", () => {
  it("explains the camera can't start and lets you type the code", async () => {
    renderApp(<App />, { route: "/scan?id=ING-0012" });
    expect(await screen.findByText(/can't use the camera|secure \(https\) page/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Type a code instead" }));
    await userEvent.type(screen.getByLabelText("Barcode or SKU"), "ING-0031{Enter}");
    expect(screen.getByText("Ready: Unsalted butter, 454 g")).toBeInTheDocument();
  });

  it("opened from the menu, picks no product until something is scanned or typed", async () => {
    renderApp(<App />, { route: "/scan" });
    expect(screen.getByRole("heading", { name: "Scan a product to start" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save and scan next" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Type a code instead" }));
    await userEvent.type(screen.getByLabelText("Barcode or SKU"), "ING-0031{Enter}");
    expect(screen.getByText("Ready: Unsalted butter, 454 g")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save and scan next" })).toBeInTheDocument();
  });

  it("offers to add a product for a code nobody has, with the code filled in", async () => {
    renderApp(<App />, { route: "/scan" });
    await userEvent.click(screen.getByRole("button", { name: "Type a code instead" }));
    await userEvent.type(screen.getByLabelText("Barcode or SKU"), "0 77777 12345 6{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Add as new product" }));
    const form = screen.getByRole("dialog");
    expect(within(form).getByDisplayValue("0 77777 12345 6")).toBeInTheDocument();
  });

  it("types an amount, saves, lists what was saved with Undo, and remembers Stock in / out", async () => {
    localStorage.removeItem("stavoz.scanMode");
    renderApp(<App />, { route: "/scan?id=ING-0031" });
    await userEvent.click(screen.getByRole("button", { name: "Stock out" }));
    const amount = screen.getByLabelText("How many");
    await userEvent.clear(amount);
    await userEvent.type(amount, "3");
    await userEvent.click(screen.getByRole("button", { name: "Save and scan next" }));
    expect(screen.getByText("Saved while scanning (1)")).toBeInTheDocument();
    expect(screen.getByText(/Took out 3/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Undone")).toBeInTheDocument();
    expect(localStorage.getItem("stavoz.scanMode")).toBe("out");
  });

  it("turns on Team Messages for a team, with a step to invite them", async () => {
    renderApp(<App />, { mode: null });
    await userEvent.click(screen.getByRole("button", { name: "Start free" }));
    await userEvent.type(screen.getByLabelText("Business name"), "Rosie's Gifts");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: /Me and my team/ }));
    await userEvent.click(screen.getByRole("button", { name: "Invite your team" }));
    expect(screen.getByRole("heading", { name: "Team" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Use Team Messages/ })).toBeChecked();
    expect(screen.getAllByRole("button", { name: "Messages" }).length).toBeGreaterThan(0);
  });
});
