import { slipRows, slipText } from "./packingSlip";
import type { Business, SalesOrder } from "../types";

const business = { name: "Green Water Aquatic", address: "123 Example St\nScarborough ON M1B 0A1", phone: "(416) 555-0123", email: "hello@greenwater.ca", website: "greenwater.ca" } as Business;
const order: SalesOrder = {
  id: "shopify-1",
  number: "#1001",
  channel: "Shopify",
  customer: "Swetha Krishnan",
  phone: "(416) 555-0199",
  at: "2026-12-08T20:41",
  lines: [{ productId: "", name: "Java Moss", qty: 1, price: 6.99 }],
  status: "toPack",
  shipping: { kind: "pickup", name: "Store pickup", place: "Shop location" },
  payment: { method: "Cash on delivery", paid: false },
};

describe("the packing slip", () => {
  it("says who picks it up, how it gets to them and how they pay, without prices", () => {
    expect(slipText(order, business)).toEqual({
      shop: "Green Water Aquatic",
      order: "Order #1001",
      date: "December 8, 2026",
      to: { title: "Pickup by", lines: ["Swetha Krishnan", "(416) 555-0199"] },
      how: ["Store pickup", "Shop location", "Payment: Cash on delivery"],
      footer: ["Green Water Aquatic", "123 Example St, Scarborough ON M1B 0A1", "hello@greenwater.ca · (416) 555-0123 · greenwater.ca"],
    });
    expect(slipRows(order, [])).toEqual([["", "Java Moss", "", "1"]]);
  });

  it("ships to the address, and leaves out what the shop hasn't filled in", () => {
    const text = slipText({ ...order, address: "88 Queen St E, Toronto ON M5C 1S6", phone: undefined, shipping: { kind: "ship", name: "Standard" }, payment: { method: "Card", paid: true } }, { name: "Shop" } as Business);
    expect(text.to).toEqual({ title: "Ship to", lines: ["Swetha Krishnan", "88 Queen St E", "Toronto ON M5C 1S6"] });
    expect(text.how).toEqual(["Standard", "Payment: Card (paid)"]);
    expect(text.footer).toEqual(["Shop"]);
  });
});

describe("the label PDF", () => {
  // A tiny 1×1 PNG stands in for EasyPost's 4×6 label
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  it("puts the label on 4×6 paper, with the packing slip after it if asked", async () => {
    const { labelPdf } = await import("./packingSlip");
    const alone = await labelPdf(png, "4x6");
    const both = await labelPdf(png, "letter", { order, business, products: [] });
    expect(alone.type).toBe("application/pdf");
    const text = await both.text();
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(text).toContain("/MediaBox [0 0 612. 792.]");
    expect(await alone.text()).toContain("/MediaBox [0 0 288. 432.]");
  });
});
