import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("ordering from a supplier typed in for the first time", () => {
  it("saves the supplier, and its email can be added right on the PO", async () => {
    renderApp(<App />, { route: "/products/BKD-0009" });
    await userEvent.click(screen.getByRole("button", { name: "Reorder" }));
    const dialog = screen.getByRole("dialog", { name: /^Reorder / });
    const supplier = within(dialog).getByPlaceholderText("Who are you ordering from?");
    await userEvent.clear(supplier);
    await userEvent.type(supplier, "Northwind Wax Supply");
    await userEvent.click(within(dialog).getByRole("button", { name: "Place order" }));

    const placed = screen.getByRole("dialog", { name: /PO #\d+ placed/ });
    await userEvent.click(within(placed).getByRole("button", { name: "Save email" }));
    expect(within(placed).getByRole("alert")).toHaveTextContent("Enter an email");
    await userEvent.type(within(placed).getByLabelText(/Northwind Wax Supply's email/), "orders@northwind.test");
    await userEvent.click(within(placed).getByRole("button", { name: "Save email" }));
    expect(placed).toHaveTextContent("Send it to orders@northwind.test");
    expect(JSON.parse(localStorage.getItem("stocknest:v2:suppliers") ?? "[]")).toContainEqual(expect.objectContaining({ name: "Northwind Wax Supply", email: "orders@northwind.test" }));
  });
});
