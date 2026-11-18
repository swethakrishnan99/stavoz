// Supplier deliveries: where each supplier order is, from ordering until it arrives.
import { daysBetween, shortDate } from "./dates";
import type { PoEvent, PurchaseOrder } from "../types";

/** Carriers with a public tracking page; the number goes on the end of the address */
export const CARRIERS: { name: string; url?: (n: string) => string }[] = [
  { name: "Canada Post", url: (n) => `https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=${encodeURIComponent(n)}` },
  { name: "Purolator", url: (n) => `https://www.purolator.com/en/shipping/tracker?pin=${encodeURIComponent(n)}` },
  { name: "UPS", url: (n) => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}` },
  { name: "FedEx", url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}` },
  { name: "DHL", url: (n) => `https://www.dhl.com/ca-en/home/tracking.html?tracking-id=${encodeURIComponent(n)}` },
  { name: "Canpar", url: (n) => `https://www.canpar.com/en/tracking/delivery_options.htm?barcode=${encodeURIComponent(n)}` },
  { name: "Supplier's own delivery" },
  { name: "Other" },
];

/** The carrier's tracking page for this order, if there is one */
export function trackingUrl(o: Pick<PurchaseOrder, "carrier" | "tracking">): string | null {
  const number = o.tracking?.replace(/\s+/g, "");
  const carrier = CARRIERS.find((c) => c.name === o.carrier);
  return number && carrier?.url ? carrier.url(number) : null;
}

export type Stage = "ordered" | "shipped" | "received" | "cancelled";

export const stageOf = (o: PurchaseOrder): Stage => o.outcome ?? (o.shippedAt ? "shipped" : "ordered");

/** How much is still to come */
export const stillToCome = (o: PurchaseOrder) => Math.max(0, Math.round((o.qty - (o.received ?? 0)) * 1000) / 1000);

/** Days until it's expected (negative: late) */
export const daysToGo = (o: PurchaseOrder, today: string) => daysBetween(today, o.due);

export const isLate = (o: PurchaseOrder, today: string) => !o.outcome && daysToGo(o, today) < 0;

/** "Arrives today", "Arrives tomorrow", "Arrives in 3 days", "2 days late" */
export function arrivalText(o: PurchaseOrder, today: string): string {
  const d = daysToGo(o, today);
  if (d < 0) return `${-d} ${d === -1 ? "day" : "days"} late`;
  if (d === 0) return "Arrives today";
  if (d === 1) return "Arrives tomorrow";
  return `Arrives in ${d} days`;
}

/** The three steps shown on each order, and when each happened */
export function steps(o: PurchaseOrder): { label: string; at?: string; done: boolean }[] {
  const arrived = o.outcome === "received" ? o.closedAt : undefined;
  return [
    { label: "Ordered", at: o.placedAt, done: true },
    { label: "Shipped", at: o.shippedAt, done: !!o.shippedAt || !!arrived },
    { label: o.received && !o.outcome ? `${o.received} of ${o.qty} arrived` : "Arrived", at: arrived, done: !!arrived },
  ];
}

/** The order's history, newest first; orders from before tracking get what can be told from them */
export function timeline(o: PurchaseOrder): PoEvent[] {
  const events = o.events?.length ? o.events : [{ at: o.placedAt ?? "", what: `Ordered ${o.qty} ${o.unit} from ${o.supplier}, due ${shortDate(o.due)}` }];
  return [...events].reverse();
}

/** The same order (supplier or customer) with one more thing in its history */
export const withEvent = <T extends { events?: PoEvent[] }>(o: T, what: string, at: string, who?: string): T => ({ ...o, events: [...(o.events ?? []), { at, what, ...(who && { who }) }] });

/** Open orders: late first, then soonest */
export const byArrival = (a: PurchaseOrder, b: PurchaseOrder) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.po - b.po);

/** A few supplier orders for the demo bakery: one on the way, one just ordered, one late, and some history */
export function sampleDeliveries(today: string, at: (daysAgo: number, time: string) => string, plusDays: (n: number) => string) {
  const open: PurchaseOrder[] = [
    {
      po: 1041,
      productId: "ING-0015",
      item: "Whole wheat flour, 10 kg",
      supplier: "Prairie Mills",
      qty: 8,
      unit: "bags",
      due: plusDays(1),
      total: 168,
      note: "",
      placedAt: at(2, "09:15"),
      shippedAt: at(1, "16:40"),
      carrier: "Purolator",
      tracking: "335209874412",
      events: [
        { at: at(2, "09:15"), what: `Ordered 8 bags from Prairie Mills, due ${shortDate(plusDays(1))}`, who: "Alex Moreau" },
        { at: at(1, "16:40"), what: "Shipped with Purolator · 335209874412", who: "Alex Moreau" },
      ],
    },
    {
      po: 1043,
      productId: "PKG-0112",
      item: "Paper bags, large",
      supplier: "PackRight",
      qty: 500,
      unit: "bags",
      due: plusDays(4),
      total: 95,
      note: "",
      placedAt: at(0, "08:05"),
      events: [{ at: at(0, "08:05"), what: `Ordered 500 bags from PackRight, due ${shortDate(plusDays(4))}`, who: "Priya Shah" }],
    },
    {
      po: 1039,
      productId: "ING-0034",
      item: "Heavy cream, 1 L",
      supplier: "Dairyland Foods",
      qty: 24,
      unit: "cartons",
      due: plusDays(-2),
      total: 132,
      note: "",
      placedAt: at(5, "10:30"),
      shippedAt: at(4, "07:50"),
      carrier: "Supplier's own delivery",
      received: 12,
      events: [
        { at: at(5, "10:30"), what: `Ordered 24 cartons from Dairyland Foods, due ${shortDate(plusDays(-2))}`, who: "Alex Moreau" },
        { at: at(4, "07:50"), what: "Shipped with Supplier's own delivery", who: "Alex Moreau" },
        { at: at(2, "11:20"), what: "Received 12 cartons (12 of 24 so far). The rest is coming.", who: "Priya Shah" },
      ],
    },
  ];
  const past: PurchaseOrder[] = [
    {
      po: 1036,
      productId: "ING-0009",
      item: "Icing sugar, 1 kg",
      supplier: "Prairie Mills",
      qty: 20,
      unit: "bags",
      due: plusDays(-6),
      total: 90,
      note: "",
      placedAt: at(9, "09:00"),
      shippedAt: at(8, "15:10"),
      carrier: "Canada Post",
      tracking: "7023 4410 8892",
      received: 20,
      closedAt: at(6, "10:45"),
      outcome: "received",
      events: [
        { at: at(9, "09:00"), what: `Ordered 20 bags from Prairie Mills, due ${shortDate(plusDays(-6))}`, who: "Alex Moreau" },
        { at: at(8, "15:10"), what: "Shipped with Canada Post · 7023 4410 8892", who: "Alex Moreau" },
        { at: at(6, "10:45"), what: "Received 20 bags. Order complete.", who: "Priya Shah" },
      ],
    },
  ];
  void today;
  return { open: Object.fromEntries(open.map((o) => [o.productId, o])) as Record<string, PurchaseOrder>, past };
}
