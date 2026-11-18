import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("Update stock on the product page", () => {
  it("lets you type the quantity, for example a count of exactly 30", async () => {
    renderApp(<App />, { route: "/products/BKD-0009" });
    const box = screen.getByRole("region", { name: "Update stock" });
    await userEvent.click(within(box).getByRole("button", { name: "Set count" }));
    const qty = within(box).getByLabelText(/^Quantity/);
    await userEvent.clear(qty);
    expect(within(box).getByRole("button", { name: "Save movement" })).toBeDisabled();
    await userEvent.type(qty, "30");
    expect(within(box).getByText(/New on-hand/)).toHaveTextContent("30");
    await userEvent.click(within(box).getByRole("button", { name: "Save movement" }));
    expect(screen.getByText(/Saved\. Croissant is now 30/)).toBeInTheDocument();
  });

  it("still steps with − and + after typing", async () => {
    renderApp(<App />, { route: "/products/BKD-0009" });
    const box = screen.getByRole("region", { name: "Update stock" });
    const qty = within(box).getByLabelText(/^Quantity/);
    await userEvent.clear(qty);
    await userEvent.type(qty, "4");
    await userEvent.click(within(box).getByRole("button", { name: "Increase quantity" }));
    expect(qty).toHaveValue(5);
  });
});
