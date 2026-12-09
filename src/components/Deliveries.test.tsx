import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

const card = (name: RegExp) => screen.getByRole("region", { name });

describe("deliveries", () => {
  it("lists the demo's supplier orders, late first, with tracking links", async () => {
    renderApp(<App />, { route: "/deliveries" });
    expect(screen.getByRole("heading", { name: "Deliveries", level: 1 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Coming/ }));
    const cards = screen.getAllByRole("region", { name: /^PO #/ });
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["PO #1039, Heavy cream, 1 L", "PO #1041, Whole wheat flour, 10 kg", "PO #1043, Paper bags, large"]);
    expect(within(cards[0]).getByText("2 days late")).toBeInTheDocument();
    expect(within(cards[0]).getByText(/12 cartons still to come/)).toBeInTheDocument();
    expect(within(cards[1]).getByRole("link", { name: /Track parcel/ })).toHaveAttribute("href", "https://www.purolator.com/en/shipping/tracker?pin=335209874412");
  });

  it("marks an order shipped with a tracking number, and moves its date", async () => {
    renderApp(<App />, { route: "/deliveries" });
    await userEvent.click(within(card(/PO #1043/)).getByRole("button", { name: "Mark shipped" }));
    const ship = screen.getByRole("dialog");
    await userEvent.selectOptions(within(ship).getByLabelText("Sent with"), "Canada Post");
    await userEvent.type(within(ship).getByLabelText(/Tracking number/), "7023 4410 8892");
    await userEvent.click(within(ship).getByRole("button", { name: "Mark shipped" }));
    expect(within(card(/PO #1043/)).getByRole("link", { name: /Track parcel/ })).toBeInTheDocument();

    await userEvent.click(within(card(/PO #1043/)).getByRole("button", { name: "New date" }));
    const date = screen.getByRole("dialog");
    const due = within(date).getByLabelText("Expected to arrive");
    await userEvent.clear(due);
    await userEvent.type(due, "2026-11-20");
    await userEvent.type(within(date).getByLabelText(/Why/), "Truck broke down");
    await userEvent.click(within(date).getByRole("button", { name: "Save date" }));
    expect(screen.getByRole("status")).toHaveTextContent("PO #1043 is now expected Fri, Nov 20.");
    await userEvent.click(within(card(/PO #1043/)).getByText("Show history"));
    expect(within(card(/PO #1043/)).getByText("Expected date moved to Fri, Nov 20 · Truck broke down")).toBeInTheDocument();
    expect(within(card(/PO #1043/)).getByText("Shipped with Canada Post · 7023 4410 8892")).toBeInTheDocument();
  });

  it("keeps an order open while part of it is still coming, then closes it into the history", async () => {
    renderApp(<App />, { route: "/deliveries" });
    await userEvent.click(within(card(/PO #1041/)).getByRole("button", { name: "Receive" }));
    let dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Decrease quantity" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Decrease quantity" }));
    expect(within(dialog).getByLabelText(/The rest is still coming/)).toBeChecked();
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark as received" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 still to come.");
    expect(within(card(/PO #1041/)).getByText("6 of 8 arrived")).toBeInTheDocument();

    await userEvent.click(within(card(/PO #1041/)).getByRole("button", { name: "Receive" }));
    dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark as received" }));
    await userEvent.click(screen.getByRole("tab", { name: /Coming/ }));
    expect(screen.queryByRole("region", { name: /PO #1041/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Received/ }));
    expect(within(card(/PO #1041/)).getByText(/took 2 days/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    expect(screen.getAllByRole("region", { name: /PO #1041/ })).toHaveLength(1); // received orders show once under All
    expect(within(card(/PO #1041/)).getByText(/on time/)).toBeInTheDocument();
  });
});
