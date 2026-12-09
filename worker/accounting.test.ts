// @vitest-environment node
import { labelsFrom, billsFrom, docLabel, netQty, refundsFrom, salesFrom, toSend, type DoneOrder, type SaleRecord } from "./accounting";

const done = (o: Partial<DoneOrder> & Pick<DoneOrder, "po" | "productId">): DoneOrder => ({ item: o.productId, supplier: "Prairie Mills", qty: 10, unit: "bags", total: 35, received: 10, closedAt: "2026-11-18T09:00", outcome: "received", ...o });
const sale = (s: Partial<SaleRecord> & Pick<SaleRecord, "id">): SaleRecord => ({ number: "1001", channel: "Manual", customer: "Ana Lima", at: "2026-11-17T10:00", status: "shipped", shippedAt: "2026-11-18T11:00", lines: [{ productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75 }], ...s });

describe("what goes to accounting", () => {
  it("makes one bill per received purchase order, for what actually arrived", () => {
    const bills = billsFrom(
      [
        done({ po: 1046, productId: "ING-0001", item: "Flour, 10 kg", received: 8 }), // 8 of 10 arrived
        done({ po: 1046, productId: "ING-0002", item: "Sugar", qty: 4, total: 10, received: 4, closedAt: "2026-11-19T08:00" }),
        done({ po: 1047, productId: "ING-0003", outcome: "cancelled" }),
        done({ po: 1040, productId: "ING-0004", closedAt: "2026-10-01T08:00" }), // before the start date
      ],
      "2026-11-01",
    );
    expect(bills).toEqual([
      {
        key: "bill:1046",
        kind: "bill",
        number: "PO-1046",
        date: "2026-11-19",
        contact: "Prairie Mills",
        note: "Stavoz purchase order #1046",
        lines: [
          { productId: "ING-0001", name: "Flour, 10 kg", qty: 8, unit: "bags", unitPrice: 3.5, amount: 28 },
          { productId: "ING-0002", name: "Sugar", qty: 4, unit: "bags", unitPrice: 2.5, amount: 10 },
        ],
      },
    ]);
  });

  it("sends shipped orders from the chosen channels, less returns", () => {
    const sales = salesFrom(
      [
        sale({ id: "a", lines: [{ productId: "P1", name: "Mug", qty: 3, price: 12, returned: 1 }, { productId: "P2", name: "Card", qty: 1, price: 4, returned: 1 }] }),
        sale({ id: "b", status: "packed" }),
        sale({ id: "c", channel: "Shopify", number: "#1042" }),
        sale({ id: "d", shippedAt: "2026-10-30T09:00" }),
      ],
      ["Manual"],
      "2026-11-01",
    );
    expect(sales).toEqual([
      { key: "sale:a", kind: "sale", number: "S-1001", date: "2026-11-18", contact: "Ana Lima", note: "Stavoz order 1001 (Manual) for Ana Lima", lines: [{ productId: "P1", name: "Mug", qty: 2, unit: "", unitPrice: 12, amount: 24 }], sale: "sale:a", after: { P1: 2, P2: 0 } },
    ]);
    expect(salesFrom([sale({ id: "c", channel: "Shopify", number: "#1042" })], ["Shopify"], "2026-11-01")[0]).toMatchObject({ number: "S-1042" });
  });

  it("skips what was sent, and tries new ones before ones that failed", () => {
    const orders = [done({ po: 1, productId: "A" }), done({ po: 2, productId: "B" }), done({ po: 3, productId: "C" })];
    const settings = { since: "2026-11-01", bills: true, channels: ["Manual" as const] };
    const keys = toSend(orders, [sale({ id: "s" })], settings, { "bill:1": "55" }, { "bill:2": "No account" }).map((d) => d.key);
    expect(keys).toEqual(["bill:3", "sale:s", "bill:2"]);
    expect(toSend(orders, [], { ...settings, bills: false }, {}, {})).toEqual([]);
    expect(docLabel({ kind: "bill", number: "PO-1046", contact: "Prairie Mills" })).toBe("PO #1046 from Prairie Mills");
    expect(docLabel({ kind: "sale", number: "S-1001", contact: "Ana" })).toBe("Order #1001 for Ana");
  });

  it("refunds what came back after a sale was sent, once", () => {
    const s = sale({ id: "a", number: "#1042", lines: [{ productId: "P1", name: "Mug", qty: 3, price: 12, returned: 2 }, { productId: "P2", name: "Card", qty: 1, price: 4 }] });
    expect(netQty(s)).toEqual({ P1: 1, P2: 1 });
    expect(netQty({ ...s, status: "cancelled" })).toEqual({ P1: 0, P2: 0 });

    // QuickBooks has 3 mugs and a card; 2 mugs came back since
    const [refund] = refundsFrom([s], { "sale:a": { P1: 3, P2: 1 } }, "2026-11-20");
    expect(refund).toEqual({
      key: "refund:a@2",
      kind: "refund",
      number: "R-1042",
      date: "2026-11-20",
      contact: "Ana Lima",
      note: "Stavoz order #1042: items returned",
      lines: [{ productId: "P1", name: "Mug", qty: 2, unit: "", unitPrice: 12, amount: 24 }],
      sale: "sale:a",
      after: { P1: 1, P2: 1 },
    });
    expect(docLabel(refund)).toBe("Refund on order #1042 for Ana Lima");
    // Once sent, QuickBooks has what Stavoz has: nothing more to refund
    expect(refundsFrom([s], { "sale:a": refund.after! }, "2026-11-20")).toEqual([]);
    // Sales never sent are never refunded
    expect(refundsFrom([s], {}, "2026-11-20")).toEqual([]);
  });
});

describe("shipping labels", () => {
  const sale = (id: string, label: Record<string, unknown>) =>
    ({ id, number: "#1003", channel: "Shopify", customer: "Swetha", at: "2026-12-08T22:22", status: "shipped", lines: [], label: { carrier: "Canada Post", service: "Expedited Parcel", tracking: "7023", cost: 12.84, at: "2026-12-09T10:00", ...label } }) as unknown as Parameters<typeof labelsFrom>[0][number];

  it("sends each real label once, as a bill from the carrier", () => {
    const docs = labelsFrom([sale("a", {}), sale("b", { test: true }), sale("c", { voided: "2026-12-09T11:00" }), sale("d", { at: "2026-11-01T10:00" })], "2026-12-01");
    expect(docs).toEqual([
      {
        key: "label:a:7023",
        kind: "bill",
        number: "L-1003",
        date: "2026-12-09",
        contact: "Canada Post",
        lines: [{ productId: "", name: "Shipping label, Expedited Parcel, tracking 7023", qty: 1, unit: "label", unitPrice: 12.84, amount: 12.84 }],
        note: "Stavoz order #1003: shipping label for Swetha",
      },
    ]);
    expect(docLabel(docs[0])).toBe("Shipping label for order #1003 (Canada Post)");
  });

  it("leaves labels out when they're switched off", () => {
    const settings = { since: "2026-12-01", bills: false, channels: [] as never[] };
    expect(toSend([], [sale("a", {})], settings, {}, {}).map((d) => d.key)).toEqual(["label:a:7023"]);
    expect(toSend([], [sale("a", {})], { ...settings, labels: false }, {}, {})).toEqual([]);
  });
});
