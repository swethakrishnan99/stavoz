import { availableQty, nextOrderNumber, orderTotal, reservedByProduct, returnPreset, returnSummary, returnable, returnsToDo, shortItems, stockForLines, withReturns } from "./sales";
import type { Product, SalesOrder } from "../types";

const product = (id: string, qty: number, extra: Partial<Product> = {}): Product => ({ id, name: id, initial: "", tint: "", cat: "", loc: "", qty, unit: "pcs", reorder: 0, unitCost: 1, ...extra });
const products = [product("A", 10), product("B", 4), product("BOX", 0, { bundle: [{ productId: "A", qty: 2 }, { productId: "B", qty: 1 }] })];
const order = (id: string, status: SalesOrder["status"], lines: [string, number][], at = "2026-11-16T09:00"): SalesOrder => ({
  id,
  number: id,
  channel: "Manual",
  customer: "Sam",
  at,
  status,
  lines: lines.map(([productId, qty]) => ({ productId, name: productId, qty, price: 5 })),
});

describe("customer orders", () => {
  it("holds stock for open orders only, counting a bundle's items", () => {
    const sales = [order("1", "toPack", [["A", 1], ["BOX", 2]]), order("2", "packed", [["B", 1]]), order("3", "shipped", [["A", 5]]), order("4", "cancelled", [["A", 5]])];
    const held = reservedByProduct(sales, products);
    expect(held.get("A")).toBe(5);
    expect(held.get("B")).toBe(3);
    expect(availableQty(10, 5)).toBe(5);
    expect(availableQty(2, 5)).toBe(0);
  });

  it("adds a product that is on an order on its own and in a bundle", () => {
    expect(stockForLines([{ productId: "A", qty: 1 }, { productId: "BOX", qty: 1 }], products)).toEqual([
      { product: products[0], qty: 3 },
      { product: products[1], qty: 1 },
    ]);
  });

  it("flags an order when earlier orders already took the stock", () => {
    const first = order("1", "toPack", [["B", 3]], "2026-11-16T08:00");
    const second = order("2", "toPack", [["B", 2]], "2026-11-16T09:00");
    expect(shortItems(first, [first, second], products)).toEqual([]);
    expect(shortItems(second, [first, second], products)).toEqual(["B"]);
  });

  it("numbers orders entered by hand from 1001", () => {
    expect(nextOrderNumber([])).toBe("1001");
    expect(nextOrderNumber([order("1007", "shipped", []), { ...order("x", "toPack", []), channel: "Shopify", number: "#2001" }])).toBe("1008");
  });

  it("lets a store item that matched no product be shown but not held or returned", () => {
    const o = { ...order("1", "shipped", [["A", 1]]), lines: [{ productId: "", name: "Tote bag", qty: 1, price: 12 }] };
    expect(reservedByProduct([{ ...o, status: "toPack" }], products).size).toBe(0);
    expect(returnable(o)).toEqual([]);
  });

  it("adds up totals and returns", () => {
    const o = order("1", "shipped", [["A", 3], ["B", 1]]);
    expect(orderTotal(o)).toBe(20);
    const lines = withReturns(o.lines, [{ productId: "A", qty: 2 }]);
    expect(lines[0].returned).toBe(2);
    expect(returnable({ ...o, lines: withReturns(lines, [{ productId: "A", qty: 5 }]) }).map((l) => l.productId)).toEqual(["B"]);
  });
});

describe("returns customers ask for in the store", () => {
  const ret = (id: string, status: "requested" | "approved" | "declined" | "closed", checked?: "restocked" | "keptOut") => ({
    id,
    status,
    at: "2026-12-11T19:00",
    lines: [
      { productId: "A", name: "A", qty: 3, reason: "Damaged" },
      { productId: "", name: "Gift card", qty: 1, reason: "Damaged" },
    ],
    ...(checked && { checked }),
  });

  it("lists the ones waiting for an answer, and the ones to check when they arrive", () => {
    const shipped = { ...order("S1", "shipped", [["A", 4]]), returns: [ret("r1", "requested"), ret("r2", "approved"), ret("r3", "closed", "keptOut"), ret("r4", "declined")] };
    expect(returnsToDo([shipped, order("S2", "shipped", [["B", 1]])]).map((t) => [t.ret.id, t.kind])).toEqual([
      ["r1", "answer"],
      ["r2", "check"],
    ]);
    expect(returnSummary(ret("r1", "requested"))).toBe("A ×3, Gift card ×1 · Damaged");
  });

  it("puts back what the return lists, but no more than can still come back", () => {
    const shipped = { ...order("S1", "shipped", [["A", 4]]), lines: [{ productId: "A", name: "A", qty: 4, price: 5, returned: 2 }] };
    expect(returnPreset(shipped, ret("r1", "approved"))).toEqual({ A: 2 });
  });
});
