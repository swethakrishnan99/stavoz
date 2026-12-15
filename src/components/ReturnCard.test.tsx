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

  it("refunds the customer once the items are checked, with the shipping unless it's unticked", async () => {
    const h = handlers();
    const refund = { quote: vi.fn(async () => ({ items: 18.98, shipping: 10, currency: "CAD" })), refund: vi.fn(async () => {}), later: vi.fn() };
    const { rerender } = render(<ReturnCard order={order} ret={ret("approved", "keptOut")} busy={false} {...h} refund={refund} />);
    expect(await screen.findByRole("button", { name: "Refund $28.98" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Shipping/ }));
    await userEvent.click(screen.getByRole("button", { name: "Refund later in Shopify" }));
    expect(refund.later).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Refund $18.98" }));
    expect(refund.refund).toHaveBeenCalledWith(false, 0);
    rerender(<ReturnCard order={order} ret={{ ...ret("closed", "keptOut"), refunded: 28.98 }} busy={false} {...h} refund={refund} />);
    expect(screen.getByText("Checked, kept out of stock · Refunded $28.98 · Return closed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Refund \$/ })).toBeNull();
  });

  it("says when Shopify can't work out the refund, and lets the shop try again", async () => {
    const refund = { quote: vi.fn().mockRejectedValueOnce(new Error("Shopify didn't answer.")).mockResolvedValueOnce({ items: 6, shipping: 0, currency: "CAD" }), refund: vi.fn(), later: vi.fn() };
    render(<ReturnCard order={order} ret={ret("approved", "restocked")} busy={false} {...handlers()} refund={refund} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't work out the refund. Shopify didn't answer.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Refund $6.00" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("takes the return label off the refund when the customer pays it", async () => {
    const label = { shipment: "shp_1", carrier: "Canada Post", service: "Expedited Parcel", tracking: "7023", cost: 12.4, currency: "CAD", url: "https://x", at: "2026-12-14T09:00" };
    const refund = { quote: vi.fn(async () => ({ items: 18.98, shipping: 10, currency: "CAD" })), refund: vi.fn(async () => {}), later: vi.fn() };
    render(<ReturnCard order={order} ret={{ ...ret("approved", "restocked"), label, labelPaidBy: "customer" }} busy={false} {...handlers()} refund={refund} />);
    expect(screen.getByText(/Return label sent/).closest("p")).toHaveTextContent("Return label sent · Canada Post 7023 · customer pays $12.40");
    expect(await screen.findByText("−$12.40")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refund $16.58" }));
    expect(refund.refund).toHaveBeenCalledWith(true, 12.4);
  });
});
