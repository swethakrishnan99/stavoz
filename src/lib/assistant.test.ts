import { buildContext, lastDays, MAX_CHARS, paragraphs } from "./assistant";
import type { DerivedProduct, Movement } from "../types";

const product = (id: string, over: Partial<DerivedProduct> = {}): DerivedProduct =>
  ({ id, name: `Item ${id}`, initial: "I", tint: "", cat: "Supplies", loc: "Shelf", qty: 10, unit: "pcs", reorder: 2, unitCost: 1.5, status: "ok", valueNum: 15, value: "$15.00", ...over }) as DerivedProduct;
const move = (over: Partial<Movement>): Movement => ({ id: Math.random().toString(), kind: "out", qty: 1, unit: "pcs", productId: "A", product: "Item A", reason: "Sold", note: "", loc: "Shelf", who: "me", at: "2026-11-20T10:00", ...over });
const base = {
  business: { name: "Rosie's Candles", currency: "CAD", type: "retail" } as never,
  summary: { products: 2, categories: 1, stockValue: "$30.00", low: 1, out: 0 },
  forecasts: {},
  orders: {},
  suppliers: [{ name: "Northwind", email: "o@n.test", phone: "", leadDays: 5 }],
  sales: [{ id: "s1", number: "1001", channel: "manual", customer: "Jane Private", at: "2026-11-25T09:00", lines: [{ productId: "A", name: "Item A", qty: 2, price: 5 }], status: "toPack" }] as never,
};

describe("what Ask Stavoz is told about the business", () => {
  it("adds up the last 30 days, leaving out counts, moves between locations and older movements", () => {
    const t = lastDays([move({ qty: 3 }), move({ reason: "Used in production", qty: 2 }), move({ kind: "in", qty: 10, reason: "Supplier delivery" }), move({ reason: "Moved between locations", qty: 4 }), move({ kind: "count", qty: 9 }), move({ at: "2026-09-01T10:00", qty: 50 })], "2026-11-29");
    expect(t.get("A")).toEqual({ sold: 3, used: 2, received: 10 });
  });

  it("lists urgent products first, and never customers' names", () => {
    const text = buildContext({ ...base, products: [product("A"), product("B", { status: "low", qty: 1 })], movements: [move({ qty: 3 })] }, "2026-11-29");
    expect(text).toContain("Business: Rosie's Candles (retail). Prices and costs in CAD. Today is 2026-11-29.");
    expect(text.indexOf("- Item B")).toBeLessThan(text.indexOf("- Item A"));
    expect(text).toContain("- Item A | A | 10 pcs | 2 | ok | 1.50 | - | Supplies | Shelf | - | 3 / 0 / 0");
    expect(text).toContain("- #1001 | 2026-11-25 | toPack | 2 × Item A");
    expect(text).toContain("- Northwind | 5 | yes");
    expect(text).not.toContain("Jane Private");
  });

  it("stays under the size the server takes, saying how many products were left out", () => {
    const many = Array.from({ length: 2000 }, (_, i) => product(`P${String(i).padStart(4, "0")}`, { name: `A fairly long product name number ${i}` }));
    const text = buildContext({ ...base, products: many, movements: [] }, "2026-11-29");
    expect(text.length).toBeLessThanOrEqual(MAX_CHARS);
    expect(text).toMatch(/\(\d+ more products not listed/);
  });

  it("turns '- ' lines in an answer into a list", () => {
    expect(paragraphs("Order these:\n- **Soy wax**\n* Wicks\n\n1. Jars\nThat's all.")).toEqual([
      { list: false, text: "Order these:" },
      { list: true, items: ["Soy wax", "Wicks", "Jars"] },
      { list: false, text: "That's all." },
    ]);
  });
});
