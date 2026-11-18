import { dailyUse, forecastAll, forecastFor, forecastLine, lasts, lastsNote, orderAmount, orderSoon, orderWhen, speed } from "./forecast";
import type { Movement, Product, PurchaseOrder } from "../types";

const today = "2026-11-18"; // a Wednesday
const move = (productId: string, at: string, qty: number, kind: Movement["kind"] = "out", reason = "Sold"): Movement => ({ id: `${productId}-${at}-${qty}`, kind, qty, unit: "pcs", productId, product: productId, reason, note: "", loc: "Front counter", who: "Me", at: `${at}T10:00` });
const product = (p: Partial<Product> & Pick<Product, "id">): Product => ({ name: p.id, initial: "A", tint: "#eee", cat: "Baked goods", loc: "Front counter", qty: 20, unit: "pcs", reorder: 5, unitCost: 1, ...p });

describe("reorder forecasting", () => {
  it("averages what was used over four weeks, leaving out moves between locations and anything older", () => {
    const moves = [
      move("A", "2026-10-01", 500), // product's first movement, long ago
      move("A", "2026-10-22", 28), // first day of the window
      move("A", "2026-11-18", 28),
      move("A", "2026-11-10", 100, "out", "Moved between locations"),
      move("A", "2026-11-12", 50, "in", "Supplier delivery"),
      move("A", "2026-11-19", 99), // tomorrow (shouldn't happen, but ignored)
    ];
    expect(dailyUse(moves, today).get("A")).toBe(2);
  });

  it("doesn't under-count a product that only started recently (but looks at a week at least)", () => {
    expect(dailyUse([move("B", "2026-11-09", 10), move("B", "2026-11-18", 10)], today).get("B")).toBe(2); // 10 days
    expect(dailyUse([move("C", "2026-11-17", 14)], today).get("C")).toBe(2); // 2 days, counted as 7
  });

  it("works out when it runs out, when to order and how much", () => {
    const f = forecastFor({ qty: 20 }, 2, 3, today)!;
    expect(f).toMatchObject({ daysLeft: 10, runsOut: "2026-11-28", orderBy: "2026-11-25", late: false, qty: 14 }); // 2 a day × 17 days − 20
    expect(forecastFor({ qty: 20 }, 0, 3, today)).toBeNull();
    expect(forecastFor({ qty: 3 }, 2, 3, today)).toMatchObject({ late: true, orderBy: "2026-11-16", qty: 31 });
  });

  it("says when, the way people do", () => {
    expect(orderWhen({ orderBy: "2026-11-17" }, today)).toBe("today");
    expect(orderWhen({ orderBy: "2026-11-19" }, today)).toBe("tomorrow");
    expect(orderWhen({ orderBy: "2026-11-20" }, today)).toBe("by Fri");
    expect(orderWhen({ orderBy: "2026-12-02" }, today)).toBe("by Dec 2");
    expect(speed(3.25, "pcs")).toBe("about 3.3 pcs a day");
    expect(speed(0.5, "bags")).toBe("about 3.5 bags a week");
    expect(lasts(0.5)).toBe("Less than a day");
    expect(lasts(10.9)).toBe("10 days");
    expect(lasts(30)).toBe("4 weeks");
    expect(lasts(400)).toBe("Over a year");
  });

  it("writes the order line and the product page note", () => {
    const f = forecastFor({ qty: 20 }, 2, 3, today)!;
    expect(forecastLine(f, "pcs", today)).toBe("Order 14 pcs by Nov 25 · runs out Sat, Nov 28");
    expect(forecastLine({ ...f, made: true }, "pcs", today)).toBe("Make 14 pcs by Nov 25 · runs out Sat, Nov 28");
    const late = forecastFor({ qty: 3 }, 2, 3, today)!;
    expect(forecastLine(late, "pcs", today)).toBe("Order 31 pcs today · runs out Thu, Nov 19, before a delivery arrives");
    expect(lastsNote(f, "pcs", false, today)).toBe("about 2 pcs a day · order 14 by Nov 25");
    expect(lastsNote(f, "pcs", true, today)).toBe("about 2 pcs a day · on order");
  });

  it("lists bought products to order within a week, but not made ones or ones already ordered", () => {
    const products = [
      product({ id: "SOON", qty: 20 }), // order by Nov 25 (7 days)
      product({ id: "LATER", qty: 40 }), // order by Dec 5
      product({ id: "MADE", qty: 10, recipe: { makes: 10, lines: [] } as unknown as Product["recipe"] }),
      product({ id: "ORDERED", qty: 10 }),
      product({ id: "LOW", qty: 4 }), // already in the low list
      product({ id: "BUNDLE", qty: 0, bundle: [] }),
    ];
    const moves = products.map((p) => move(p.id, "2026-10-22", 56)); // 2 a day over the four weeks
    const forecasts = forecastAll(products, moves, [], today);
    expect(Object.keys(forecasts)).toEqual(["SOON", "LATER", "MADE", "ORDERED", "LOW"]);
    expect(forecasts.MADE.made).toBe(true);
    const orders = { ORDERED: { po: 1 } as PurchaseOrder };
    expect(orderSoon(products, forecasts, orders, today).map((p) => p.id)).toEqual(["SOON"]);
    expect(orderAmount({ id: "SOON", left: 20, reorder: 5 }, forecasts)).toBe(14);
    expect(orderAmount({ id: "SOON", left: 20, reorder: 40 }, forecasts)).toBe(21); // back above the reorder point
    expect(orderAmount({ id: "NEW", left: 2, reorder: 5 }, forecasts)).toBe(8); // no history: twice the reorder point
  });
});
