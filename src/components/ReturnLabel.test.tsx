import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../test/render";
import ReturnLabel from "./ReturnLabel";
import type { SaleReturn, SalesOrder } from "../types";

const order: SalesOrder = {
  id: "shopify-1",
  number: "#1011",
  channel: "Shopify",
  customer: "Sam Lee",
  address: "16 Lawndale Rd, Scarborough ON M1M 3R6",
  at: "2026-12-10T10:00",
  status: "shipped",
  lines: [{ productId: "FOOD-1", name: "Fish flakes", qty: 2, price: 9.49, uid: "11" }],
};
const ret: SaleReturn = { id: "gid://shopify/Return/1", name: "#1011-R1", status: "requested", at: "2026-12-11T19:02", lines: [{ uid: "11", productId: "FOOD-1", name: "Fish flakes", qty: 2 }] };

describe("approving a return", () => {
  it("buys a return label (demo rates here) and lets the shop say who pays for it", async () => {
    const onApprove = vi.fn(async () => {});
    renderApp(<ReturnLabel order={order} ret={ret} onApprove={onApprove} onClose={() => {}} />);
    expect(screen.getByRole("radio", { name: /Send a return label/ })).toBeChecked();
    await userEvent.type(screen.getByPlaceholderText("Weight"), "0.5");
    await userEvent.click(screen.getByRole("button", { name: "Get rates" }));
    expect(screen.getByRole("radio", { name: /Customer/ })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: /^Shop/ }));
    await userEvent.click(screen.getByRole("button", { name: "Approve and send label · $12.40" }));
    expect(onApprove).toHaveBeenCalledWith(expect.objectContaining({ paidBy: "shop", label: expect.objectContaining({ carrier: "Canada Post", cost: 12.4 }) }));
  });

  it("approves without a label", async () => {
    const onApprove = vi.fn(async () => {});
    renderApp(<ReturnLabel order={order} ret={ret} onApprove={onApprove} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: /No label/ }));
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onApprove).toHaveBeenCalledWith(undefined);
  });
});
