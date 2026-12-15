import { draftOrders, draftTotal, forecastFacts, forecastNeeds, NO_SUPPLIER, parseAction, toOrder, usage } from "./agent";
import { addDays } from "./dates";
import type { DerivedProduct, Movement, PurchaseOrder } from "../types";

const today = "2026-12-15";
const sold = (productId: string, daysAgo: number, qty: number, reason = "Sold"): Movement => ({
  id: `${productId}-${daysAgo}-${qty}`,
  kind: "out",
  qty,
  unit: "pcs",
  productId,
  product: productId,
  reason,
  note: "",
  loc: "Shop",
  who: "",
  at: `${addDays(today, -daysAgo)}T10:00`,
});
const product = (id: string, qty: number, more: Partial<DerivedProduct> = {}) =>
  ({ id, name: id, qty, reorder: 5, unit: "pcs", unitCost: 2, supplier: "Aqua", loc: "Shop", status: qty <= 0 ? "out" : qty <= 5 ? "low" : "ok", ...more }) as DerivedProduct;

describe("the agent's tools", () => {
  it("reads a tool call from the model, and only a real one", () => {
    expect(parseAction('{"tool":"forecast","days":21}')).toEqual({ tool: "forecast", days: 21 });
    expect(parseAction('```json\n{"tool":"draft_orders"}\n```')).toEqual({ tool: "draft_orders" });
    expect(parseAction('{"tool":"forecast","days":400}')).toEqual({ tool: "forecast", days: 60 });
    expect(parseAction('{"tool":"forecast"}')).toEqual({ tool: "forecast", days: 14 });
    expect(parseAction('{"tool":"delete_everything"}')).toBeNull();
    expect(parseAction("Order more flour soon.")).toBeNull();
    expect(parseAction("{not json}")).toBeNull();
  });

  it("weights recent weeks more, and sees an item speeding up", () => {
    // 8 weeks of history: 1 a day for six weeks, then 3 a day for the last two
    const moves = Array.from({ length: 56 }, (_, d) => sold("tetra", d, d < 14 ? 3 : 1));
    const u = usage(moves, today).get("tetra")!;
    expect(u.trend).toBe("up");
    expect(u.perDay).toBeGreaterThan(1.5); // a plain average would be 1.5
    expect(u.perDay).toBeLessThan(3);
    // Moves between locations aren't sales
    expect(usage([sold("x", 30, 1), sold("x", 2, 50, "Moved between locations")], today).get("x")!.perDay).toBeCloseTo(4 / 210, 3);
  });

  it("works out what to order for the period, counting stock on order, delivery time and packs", () => {
    const moves = [...Array.from({ length: 28 }, (_, d) => sold("a", d, 2)), ...Array.from({ length: 28 }, (_, d) => sold("b", d, 1)), sold("new", 3, 4)];
    const orders = { b: { po: 1, productId: "b", qty: 30, received: 0 } as PurchaseOrder };
    const rows = forecastNeeds({ products: [product("a", 10, { pack: { name: "case", size: 12 } }), product("b", 5), product("new", 2), product("idle", 9)], movements: moves, orders, suppliers: [{ name: "Aqua", leadDays: 3 } as never] }, today, 21);
    const a = rows.find((r) => r.id === "a")!;
    expect(a.perDay).toBe(2);
    expect(a.order).toBe(48); // 2 × (21 + 3) − 10 = 38, in whole cases of 12
    expect(a.runsOut).toBe("2026-12-20");
    expect(rows.find((r) => r.id === "b")!.order).toBe(0); // 5 here + 30 on order lasts
    expect(rows.find((r) => r.id === "new")!.short).toBe(4);
    expect(rows.some((r) => r.id === "idle")).toBe(false);
    expect(rows.at(-1)!.id).toBe("new");
    expect(forecastFacts(rows, 21, today)).toContain("- a: sells 2 pcs/day; has 10; runs out 2026-12-20; order 48");
  });

  it("drafts one order per supplier, leaves out what's on order, and keeps items without a supplier apart", () => {
    const products = [product("heater", 0), product("stone", 2), product("net", 1, { supplier: "" }), product("ordered", 0)];
    const reorderList = products.map((p) => ({ id: p.id, name: p.name, left: p.qty, reorder: 5, loc: "Shop", status: "low", unit: "pcs", unitCost: 2, supplier: p.supplier })) as never;
    const drafts = draftOrders({ products, orders: { ordered: {} as PurchaseOrder }, suppliers: [{ name: "Aqua", leadDays: 4 } as never], reorderList }, today);
    expect(drafts.map((d) => d.supplier)).toEqual(["Aqua", NO_SUPPLIER]);
    expect(drafts[0].lines.map((l) => [l.id, l.qty])).toEqual([["heater", 10], ["stone", 8]]);
    expect(drafts[0].due).toBe("2026-12-19");
    expect(draftTotal(drafts[0])).toBe(36);
    expect(toOrder(drafts[0], 42)).toEqual([
      expect.objectContaining({ po: 42, productId: "heater", supplier: "Aqua", qty: 10, total: 20, due: "2026-12-19", note: "Drafted by Ask Stavoz" }),
      expect.objectContaining({ po: 42, productId: "stone", qty: 8, total: 16 }),
    ]);
  });
});
