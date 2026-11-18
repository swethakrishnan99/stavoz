import { arrivalText, isLate, stageOf, steps, stillToCome, timeline, trackingUrl } from "./deliveries";
import { applyRemote, changesToPush, itemsOf } from "./cloud/records";
import { DEFAULT_ALERTS, DEFAULT_BUSINESS } from "./sampleData";
import type { PurchaseOrder } from "../types";

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({ po: 1046, productId: "ING-0031", item: "Butter", supplier: "Dairyland Foods", qty: 20, unit: "blocks", due: "2026-11-10", total: 140, note: "", ...over });

describe("supplier deliveries", () => {
  it("says when it's expected, and when it's late", () => {
    expect(arrivalText(po(), "2026-11-10")).toBe("Arrives today");
    expect(arrivalText(po(), "2026-11-09")).toBe("Arrives tomorrow");
    expect(arrivalText(po(), "2026-11-06")).toBe("Arrives in 4 days");
    expect(arrivalText(po(), "2026-11-11")).toBe("1 day late");
    expect(arrivalText(po(), "2026-11-13")).toBe("3 days late");
    expect(isLate(po(), "2026-11-11")).toBe(true);
    expect(isLate(po({ outcome: "received" }), "2026-11-11")).toBe(false);
  });

  it("links tracking numbers to the carrier's page", () => {
    expect(trackingUrl(po({ carrier: "Canada Post", tracking: "7023 4410 8892" }))).toBe("https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=702344108892");
    expect(trackingUrl(po({ carrier: "UPS", tracking: "1Z999" }))).toBe("https://www.ups.com/track?tracknum=1Z999");
    expect(trackingUrl(po({ carrier: "Supplier's own delivery", tracking: "x" }))).toBeNull();
    expect(trackingUrl(po({ carrier: "Purolator" }))).toBeNull();
  });

  it("shows the steps, part deliveries and the history", () => {
    expect(stageOf(po())).toBe("ordered");
    expect(stageOf(po({ shippedAt: "2026-11-07T09:00" }))).toBe("shipped");
    const part = po({ shippedAt: "2026-11-07T09:00", received: 12 });
    expect(stillToCome(part)).toBe(8);
    expect(steps(part).map((s) => [s.label, s.done])).toEqual([["Ordered", true], ["Shipped", true], ["12 of 20 arrived", false]]);
    expect(timeline(po({ events: [{ at: "a", what: "Ordered" }, { at: "b", what: "Shipped" }] })).map((e) => e.what)).toEqual(["Shipped", "Ordered"]);
    expect(timeline(po())[0].what).toMatch(/^Ordered 20 blocks from Dairyland Foods/); // orders from before tracking
  });

  it("syncs finished orders alongside open ones without mixing them up", () => {
    const state = { products: [], movements: [], orders: { "ING-0031": po({ po: 1050 }) }, pastOrders: [po({ outcome: "received", closedAt: "2026-11-09T10:00" })], locations: [], suppliers: [], batches: [], sales: [], business: { ...DEFAULT_BUSINESS, categories: [] }, alerts: DEFAULT_ALERTS, nextPo: 1051 };
    const sent = changesToPush(state, {}).filter((r) => r.collection === "orders");
    expect(sent.map((r) => r.id).sort()).toEqual(["ING-0031", "done-1046-ING-0031"]);
    const empty = { ...state, orders: {}, pastOrders: [] };
    const back = applyRemote(empty, sent, {}).state;
    expect(Object.keys(back.orders)).toEqual(["ING-0031"]);
    expect(back.pastOrders.map((o) => o.po)).toEqual([1046]);
    expect(itemsOf(back).orders.size).toBe(2);
  });
});
