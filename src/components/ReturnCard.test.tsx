import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReturnCard from "./ReturnCard";
import type { SaleReturn, SalesOrder } from "../types";

const order: SalesOrder = {
  id: "shopify-1",
  number: "#1011",
  channel: "Shopify",
  customer: "Sam",
  at: "2026-12-10T10:00",
  status: "shipped",
  lines: [{ productId: "FOOD-1", name: "Betta pellets", qty: 2, price: 6, uid: "11" }],
};
const ret = (status: SaleReturn["status"], checked?: SaleReturn["checked"]): SaleReturn => ({
  id: "gid://shopify/Return/1",
  name: "#1011-R1",
  status,
  at: "2026-12-11T19:02",
  lines: [{ uid: "11", productId: "FOOD-1", name: "Betta pellets", qty: 1, reason: "Wrong item", note: "I ordered the guppy flakes." }],
  ...(checked && { checked }),
});
const handlers = () => ({ onApprove: vi.fn(), onDecline: vi.fn(), onPutBack: vi.fn(), onKeepOut: vi.fn() });

describe("a return on an order", () => {
  it("shows what's coming back and why, and lets the shop approve or decline with a message", async () => {
    const h = handlers();
    render(<ReturnCard order={order} ret={ret("requested")} busy={false} {...h} />);
    expect(screen.getByText("Reason: Wrong item")).toBeInTheDocument();
    expect(screen.getByText(/I ordered the guppy flakes/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(h.onApprove).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    await userEvent.type(screen.getByRole("textbox"), "Opened food can't come back");
    await userEvent.click(screen.getByRole("button", { name: "Decline return" }));
    expect(h.onDecline).toHaveBeenCalledWith("Opened food can't come back");
  });

  it("asks the shop to check the items once approved, before anything goes back in stock", async () => {
    const h = handlers();
    const { rerender } = render(<ReturnCard order={order} ret={ret("approved")} busy={false} {...h} />);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Put back in stock" }));
    expect(h.onPutBack).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Don't put back" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep out of stock" }));
    expect(h.onKeepOut).toHaveBeenCalled();
    rerender(<ReturnCard order={order} ret={ret("closed", "keptOut")} busy={false} {...h} />);
    expect(screen.getByText("Checked, kept out of stock")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put back in stock" })).toBeNull();
  });
});
