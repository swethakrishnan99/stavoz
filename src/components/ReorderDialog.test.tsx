import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReorderDialog from "./ReorderDialog";
import { renderApp } from "../test/render";
import type { ReorderItem } from "../types";

const cups: ReorderItem = { id: "PKG-0200", name: "Paper cups", left: 30, reorder: 50, loc: "Back room", status: "low", unit: "pcs", unitCost: 0.1, supplier: "BoxCo", pack: { name: "case", size: 24 } };

describe("ReorderDialog with a product sold in cases", () => {
  it("orders whole cases and records the order in single units", async () => {
    const onOrder = vi.fn();
    renderApp(<ReorderDialog item={cups} poNumber={1100} onOrder={onOrder} onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog");
    // The suggested amount is rounded up to whole cases
    expect(dialog).toHaveTextContent("3cases · 72 pcs");
    await userEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    expect(dialog).toHaveTextContent("4cases · 96 pcs");
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));
    expect(onOrder).toHaveBeenCalledWith(expect.objectContaining({ qty: 96, unit: "pcs", total: 9.6, pack: { name: "case", size: 24 } }));
  });

  it("can still order single units", async () => {
    const onOrder = vi.fn();
    renderApp(<ReorderDialog item={cups} poNumber={1100} onOrder={onOrder} onClose={() => {}} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "pcs" }));
    await userEvent.click(screen.getByRole("button", { name: "Place order" }));
    const order = onOrder.mock.calls[0][0];
    expect(order.qty).toBe(72);
    expect(order.pack).toBeUndefined();
  });
});
