import { daysLeft, restored, stillKept } from "./trash";
import { applyRemote, itemsOf, type SyncedState } from "./cloud/records";
import type { DeletedProduct, Product } from "../types";

const product = (p: Partial<Product> & Pick<Product, "id" | "name">): Product => ({ initial: p.name[0], tint: "#eee", cat: "Filters", loc: "Storage", qty: 3, unit: "pcs", reorder: 0, unitCost: 1, ...p });
const NOW = Date.UTC(2026, 11, 8, 18);
const deleted = (p: Product, daysAgo: number): DeletedProduct => ({ product: p, deletedAt: new Date(NOW - daysAgo * 86_400_000).toISOString(), by: "Swetha" });

describe("recently deleted products", () => {
  it("keeps them 30 days", () => {
    const fresh = deleted(product({ id: "A", name: "Air pump" }), 1);
    const old = deleted(product({ id: "B", name: "Bucket" }), 31);
    expect(stillKept([fresh, old], NOW)).toEqual([fresh]);
    expect(daysLeft(fresh, NOW)).toBe(29);
    expect(daysLeft(deleted(product({ id: "C", name: "C" }), 29.9), NOW)).toBe(1);
  });

  it("puts a product back as it was", () => {
    const p = product({ id: "AQA-PUMP-1", name: "Air pump", qty: 7, shopify: { variant: "5", item: "I5" } });
    expect(restored(deleted(p, 2), [])).toEqual({ product: p });
  });

  it("gives it a new SKU if its old one was taken meanwhile, and leaves a Shopify link another product has now", () => {
    const p = product({ id: "AQA-PUMP-1", name: "Air pump", shopify: { variant: "5", item: "I5" } });
    const now = [product({ id: "aqa-pump-1", name: "New pump", shopify: { variant: "5", item: "I5" } })];
    const r = restored(deleted(p, 2), now);
    expect(r.newSku).toBeTruthy();
    expect(r.newSku).not.toBe("AQA-PUMP-1");
    expect(r.product).toMatchObject({ id: r.newSku, name: "Air pump" });
    expect(r.product.shopify).toBeUndefined();
  });

  it("syncs as settings records, and comes back from the cloud", () => {
    const d = deleted(product({ id: "A", name: "Air pump" }), 1);
    const state = { products: [], movements: [], orders: {}, pastOrders: [], locations: [], suppliers: [], batches: [], sales: [], business: {} as SyncedState["business"], alerts: {} as SyncedState["alerts"], nextPo: 1, trash: [d] } as SyncedState;
    expect(itemsOf(state).settings.get("trash:A")).toEqual(d);
    const empty = { ...state, trash: [] };
    const { state: next, synced } = applyRemote(empty, [{ collection: "settings", id: "trash:A", data: d }], {});
    expect(next.trash).toEqual([d]);
    const { state: gone } = applyRemote(next, [{ collection: "settings", id: "trash:A", data: null, deleted: true }], synced);
    expect(gone.trash).toEqual([]);
  });
});
