import { bestSellers, quietStock, salesByChannel } from "./channels";
import { withDerived } from "./inventory";
import type { Movement, Product, SalesOrder } from "../types";

const product = (id: string, extra: Partial<Product> = {}): Product => ({ id, name: id, initial: "", tint: "", cat: "", loc: "", qty: 10, unit: "pcs", reorder: 0, unitCost: 1, price: 4, ...extra });
const products = [product("A"), product("B", { price: 10 }), product("C", { qty: 0 }), product("D", { qty: 5, unitCost: 3 })];
let n = 0;
const move = (productId: string, qty: number, at: string, extra: Partial<Movement> = {}): Movement => ({ id: `m${++n}`, kind: "out", qty, unit: "pcs", productId, product: productId, reason: "Sold", note: "", loc: "", who: "Alex", at, ...extra });
const shipped = (id: string, channel: SalesOrder["channel"], at: string, lines: [string, number, number, number?][]): SalesOrder => ({
  id,
  number: id,
  channel,
  customer: "Sam",
  at,
  shippedAt: at,
  status: "shipped",
  lines: lines.map(([productId, qty, price, returned]) => ({ productId, name: productId, qty, price, returned })),
});

describe("sales by channel", () => {
  const movements = [
    move("A", 3, "2026-11-10T09:00"), // in store: 3 × $4
    move("B", 1, "2026-11-11T09:00", { id: "sq-ORD1-a", who: "Square", note: "Square sale" }),
    move("A", 2, "2026-11-11T09:00", { id: "sq-ORD1-b", who: "Square", note: "Square sale" }), // same Square order
    move("A", 5, "2026-11-12T09:00", { note: "Order #1042 · Shopify · Priya" }), // counted with its order
    move("A", 9, "2026-10-01T09:00"), // before the period
    move("A", 4, "2026-11-12T09:00", { reason: "Used in production" }),
  ];
  const sales = [
    shipped("#1042", "Shopify", "2026-11-12T10:00", [["A", 5, 3.5, 1]]),
    shipped("1001", "Manual", "2026-11-13T10:00", [["B", 2, 9]]),
    { ...shipped("1002", "Manual", "2026-11-13T10:00", [["B", 9, 9]]), status: "toPack" as const },
  ];

  it("adds orders at their price less returns, and till sales at the selling price", () => {
    expect(salesByChannel(movements, sales, products, "2026-11-01", "2026-11-16")).toEqual([
      { channel: "Square", label: "Square", revenue: 18, units: 3, orders: 1 },
      { channel: "Manual", label: "Phone and email orders", revenue: 18, units: 2, orders: 1 },
      { channel: "Shopify", label: "Shopify", revenue: 14, units: 4, orders: 1 },
      { channel: "In store", label: "In store", revenue: 12, units: 3, orders: 1 },
    ]);
  });

  it("ranks best sellers by sales value across every channel", () => {
    expect(bestSellers(movements, products, "2026-11-01", "2026-11-16").map((b) => [b.id, b.units, b.revenue])).toEqual([
      ["A", 10, 40],
      ["B", 1, 10],
    ]);
  });
});

describe("stock that isn't moving", () => {
  it("lists products with stock that nothing has taken out of for 60 days, most money first", () => {
    const derived = products.map(withDerived);
    const movements = [move("A", 1, "2026-11-01T09:00"), move("B", 1, "2026-08-01T09:00"), move("D", 1, "2026-11-10T09:00", { reason: "Moved between locations" })];
    expect(quietStock(derived, movements, "2026-11-16").map((q) => [q.id, q.lastOut])).toEqual([
      ["D", null],
      ["B", "2026-08-01"],
    ]);
  });
});
