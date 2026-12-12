// Customer orders: what's waiting to be packed and shipped, and the stock held for it.
// Stock is held (reserved) from the moment an order comes in and leaves on hand when it ships,
// so "available" is what can still be promised to the next customer.
import { round3 } from "./recipes";
import { addDays } from "./dates";
import { trackingUrl as carrierUrl } from "./deliveries";
import type { PoEvent, Product, SaleReturn, SalesLine, SalesOrder, SalesStatus } from "../types";

export const STATUS_LABELS: Record<SalesStatus, string> = {
  toPack: "To pack",
  packed: "Packed",
  shipped: "Shipped",
  cancelled: "Cancelled",
};

/** Shipped and the carrier (or someone here) says it arrived */
export const isDelivered = (o: SalesOrder) => o.status === "shipped" && !!o.deliveredAt;

/** Ordered → Packed → Shipped → Delivered, and when each happened */
export function saleSteps(o: SalesOrder): { label: string; at?: string; done: boolean }[] {
  const shipped = o.status === "shipped";
  // Collected in the shop: no shipping step
  if (o.shipping?.kind === "pickup")
    return [
      { label: "Ordered", at: o.at, done: true },
      { label: o.packedAt && !shipped ? "Ready for pickup" : "Packed", at: o.packedAt, done: !!o.packedAt || shipped },
      { label: "Picked up", at: o.deliveredAt ?? o.shippedAt, done: shipped },
    ];
  return [
    { label: "Ordered", at: o.at, done: true },
    { label: "Packed", at: o.packedAt, done: !!o.packedAt || shipped },
    { label: "Shipped", at: o.shippedAt, done: shipped },
    { label: o.delivery && !o.deliveredAt ? o.delivery : "Delivered", at: o.deliveredAt, done: !!o.deliveredAt },
  ];
}

/** The order's history, newest first (orders from before this was kept get what can be told) */
export function saleTimeline(o: SalesOrder): PoEvent[] {
  if (o.events?.length) return [...o.events].reverse();
  const told: PoEvent[] = [{ at: o.at, what: o.channel === "Manual" ? "Order taken" : `Ordered on ${o.channel}` }];
  if (o.packedAt) told.push({ at: o.packedAt, what: "Packed" });
  if (o.shippedAt) told.push({ at: o.shippedAt, what: `Shipped${o.tracking ? ` · ${o.tracking}` : ""}` });
  if (o.deliveredAt) told.push({ at: o.deliveredAt, what: "Delivered" });
  return told.reverse();
}

/** Where to follow the parcel: the store's link, or the carrier's page for the number */
export const saleTrackingUrl = (o: SalesOrder) => o.trackingUrl ?? carrierUrl(o);

/** Orders whose stock is still held */
export const isOpen = (o: SalesOrder) => o.status === "toPack" || o.status === "packed";

export const orderTotal = (o: Pick<SalesOrder, "lines">) => o.lines.reduce((n, l) => n + l.qty * l.price, 0);
export const orderUnits = (o: Pick<SalesOrder, "lines">) => o.lines.reduce((n, l) => n + l.qty, 0);

/** The stocked products a line takes: a bundle's items, or the product itself */
export function stockFor(productId: string, qty: number, products: Product[]): { product: Product; qty: number }[] {
  const p = products.find((x) => x.id === productId);
  if (!p) return [];
  if (!p.bundle) return [{ product: p, qty }];
  return p.bundle.flatMap((l) => {
    const item = products.find((x) => x.id === l.productId);
    return item ? [{ product: item, qty: round3(l.qty * qty) }] : [];
  });
}

/** Everything some lines take from stock, one entry per product (a product can be in a bundle and on its own) */
export function stockForLines(lines: { productId: string; qty: number }[], products: Product[]): { product: Product; qty: number }[] {
  const total = new Map<string, { product: Product; qty: number }>();
  for (const l of lines) {
    for (const s of stockFor(l.productId, l.qty, products)) {
      const seen = total.get(s.product.id);
      total.set(s.product.id, { product: s.product, qty: round3((seen?.qty ?? 0) + s.qty) });
    }
  }
  return [...total.values()];
}

/** How much of each product open orders are holding */
export function reservedByProduct(sales: SalesOrder[], products: Product[]): Map<string, number> {
  const held = new Map<string, number>();
  for (const s of stockForLines(sales.filter(isOpen).flatMap((o) => o.lines), products)) held.set(s.product.id, s.qty);
  return held;
}

/** On hand minus what open orders hold, never below zero */
export const availableQty = (onHand: number, reserved: number) => Math.max(0, round3(onHand - reserved));

/**
 * Products an order can't be packed from right now: there isn't enough on hand for this order
 * on top of the orders that came in before it.
 */
export function shortItems(order: SalesOrder, sales: SalesOrder[], products: Product[]): string[] {
  const earlier = sales.filter((o) => isOpen(o) && o.id !== order.id && o.at <= order.at);
  const before = reservedByProduct(earlier, products);
  return stockForLines(order.lines, products)
    .filter((s) => s.qty > s.product.qty - (before.get(s.product.id) ?? 0))
    .map((s) => s.product.name);
}

/** The next order number for orders entered by hand */
export function nextOrderNumber(sales: SalesOrder[]): string {
  const used = sales.filter((o) => o.channel === "Manual").map((o) => Number(o.number)).filter(Number.isFinite);
  return String(Math.max(1000, ...used) + 1);
}

/** Lines that can still come back (an item from a store that matched no product can't), with how many */
export const returnable = (o: SalesOrder) => o.lines.map((l) => ({ ...l, left: round3(l.qty - (l.returned ?? 0)) })).filter((l) => l.productId && l.left > 0);

/** Adds returned quantities to an order's lines */
export function withReturns(lines: SalesLine[], back: { productId: string; qty: number }[]): SalesLine[] {
  return lines.map((l) => {
    const r = back.find((b) => b.productId === l.productId);
    return r ? { ...l, returned: round3(Math.min(l.qty, (l.returned ?? 0) + r.qty)) } : l;
  });
}

/** A return that came back from the customer and hasn't been checked yet (put back in stock or kept out) */
export const toCheck = (r: SaleReturn) => (r.status === "approved" || r.status === "closed") && !r.checked;

/** Returns that need the shop: asked for (approve or decline), or on their way back (check them when they arrive) */
export type ReturnToDo = { order: SalesOrder; ret: SaleReturn; kind: "answer" | "check" };
export function returnsToDo(sales: SalesOrder[]): ReturnToDo[] {
  return sales.flatMap((order) =>
    (order.returns ?? []).flatMap((ret): ReturnToDo[] => (ret.status === "requested" ? [{ order, ret, kind: "answer" }] : toCheck(ret) ? [{ order, ret, kind: "check" }] : []))
  );
}

/** "Betta pellets ×1 · Wrong item": what's coming back and why, in one line */
export function returnSummary(ret: SaleReturn) {
  const items = ret.lines.map((l) => `${l.name} ×${l.qty}`).join(", ");
  const reasons = [...new Set(ret.lines.flatMap((l) => (l.reason ? [l.reason] : [])))];
  return [items, ...reasons].filter(Boolean).join(" · ");
}

/** How many of each product to put back for a return: what it lists, no more than can still come back */
export function returnPreset(order: SalesOrder, ret: SaleReturn): Record<string, number> {
  const left = new Map(returnable(order).map((l) => [l.productId, l.left]));
  const out: Record<string, number> = {};
  for (const l of ret.lines) {
    if (!l.productId || !left.has(l.productId)) continue;
    out[l.productId] = Math.min(left.get(l.productId)!, (out[l.productId] ?? 0) + l.qty);
  }
  return out;
}

/** A few orders for the demo bakery, ordered earlier today */
export function sampleSales(today: string): SalesOrder[] {
  const yesterday = addDays(today, -1);
  const line = (productId: string, name: string, qty: number, price: number): SalesLine => ({ productId, name, qty, price });
  return [
    {
      id: "so-demo-1",
      number: "#1043",
      channel: "Shopify",
      customer: "Priya Raman",
      address: "88 Queen St E, Toronto ON M5C 1S6",
      phone: "(416) 555-0142",
      at: `${today}T09:12`,
      lines: [line("BKD-0020", "Pastry gift box, 6 pieces", 1, 24), line("BKD-0009", "Croissant", 4, 3.75)],
      status: "toPack",
      shipping: { kind: "ship", name: "Standard shipping", charged: 15 },
      payment: { method: "Card", paid: true },
    },
    {
      id: "so-demo-5",
      number: "#1044",
      channel: "Shopify",
      customer: "Daniel Okafor",
      phone: "(647) 555-0187",
      at: `${today}T09:48`,
      lines: [line("BKD-0006", "Cinnamon roll", 4, 4.5)],
      status: "toPack",
      shipping: { kind: "pickup", name: "Store pickup", place: "Maple Street Bakery" },
      payment: { method: "Cash on delivery", paid: false },
      externalId: "5814793224401",
    },
    {
      id: "so-demo-2",
      number: "1012",
      channel: "Manual",
      customer: "Corner Café",
      note: "Pick up at the back door",
      at: `${today}T08:40`,
      lines: [line("BKD-0006", "Cinnamon roll", 12, 4.5)],
      status: "packed",
      packedAt: `${today}T09:30`,
    },
    {
      id: "so-demo-3",
      number: "#1041",
      channel: "Shopify",
      customer: "Marcus Lee",
      address: "12 Elm Ave, Scarborough ON M1K 2B4",
      at: `${today}T07:55`,
      lines: [line("BKD-0020", "Pastry gift box, 6 pieces", 2, 24)],
      status: "shipped",
      packedAt: `${today}T08:10`,
      shippedAt: `${today}T08:25`,
      carrier: "Canada Post",
      tracking: "7023 4410 8892",
      delivery: "In transit",
      shipping: { kind: "ship", name: "Standard shipping" },
      payment: { method: "Card", paid: true },
      events: [
        { at: `${today}T07:55`, what: "Ordered on Shopify" },
        { at: `${today}T08:10`, what: "Packed", who: "Priya" },
        { at: `${today}T08:25`, what: "Shipped with Canada Post · 7023 4410 8892", who: "Priya" },
        { at: `${today}T09:40`, what: "In transit · Toronto ON", who: "Shopify" },
      ],
    },
    {
      id: "so-demo-4",
      number: "#1038",
      channel: "Shopify",
      customer: "Aisha Khan",
      address: "301 Front St W, Toronto ON M5V 2T6",
      at: `${yesterday}T10:05`,
      lines: [line("BKD-0006", "Cinnamon roll", 6, 4.5)],
      status: "shipped",
      packedAt: `${yesterday}T10:40`,
      shippedAt: `${yesterday}T11:15`,
      carrier: "Canada Post",
      tracking: "7023 4410 8811",
      deliveredAt: `${today}T08:50`,
      events: [
        { at: `${yesterday}T10:05`, what: "Ordered on Shopify" },
        { at: `${yesterday}T10:40`, what: "Packed", who: "Alex" },
        { at: `${yesterday}T11:15`, what: "Shipped with Canada Post · 7023 4410 8811", who: "Alex" },
        { at: `${today}T07:30`, what: "Out for delivery · Toronto ON", who: "Shopify" },
        { at: `${today}T08:50`, what: "Delivered · Toronto ON", who: "Shopify" },
        { at: `${today}T10:20`, what: "Return requested · 2 items · Damaged", who: "Shopify" },
      ],
      returns: [
        {
          id: "gid://shopify/Return/demo-1038",
          name: "#1038-R1",
          status: "requested",
          at: `${today}T10:20`,
          lines: [{ productId: "BKD-0006", name: "Cinnamon roll", qty: 2, reason: "Damaged", note: "Two were squashed in the box." }],
        },
      ],
    },
  ];
}
