// Where sales come from, what sells best, and what isn't moving.
// Orders (entered by hand or from Shopify) count at the price they sold for, less anything returned.
// Sales recorded straight on a product (in store) or from Square count at the product's selling price.
import { TRANSFER } from "./alerts";
import { daysBetween } from "./dates";
import type { DerivedProduct, Movement, Product, SalesOrder } from "../types";

export const SOLD = "Sold";
export const QUIET_DAYS = 60;

/** How each channel is named in reports */
export const CHANNEL_LABELS: Record<string, string> = {
  "In store": "In store",
  Square: "Square",
  Shopify: "Shopify",
  Manual: "Phone and email orders",
  WooCommerce: "WooCommerce",
  Etsy: "Etsy",
};

export interface ChannelTotal {
  channel: string;
  label: string;
  revenue: number;
  units: number;
  orders: number; // orders shipped; for till sales, the number of sales
}

export interface BestSeller {
  id: string;
  name: string;
  unit: string;
  units: number;
  revenue: number;
}

export interface QuietProduct {
  id: string;
  name: string;
  qty: number;
  unit: string;
  value: number;
  lastOut: string | null; // day of the last stock out, if any
}

const day = (stamp: string) => stamp.slice(0, 10);
const within = (stamp: string | undefined, from: string, to: string) => !!stamp && day(stamp) >= from && day(stamp) <= to;

/** A Sold movement that an order made when it shipped (counted with its order instead) */
const fromOrder = (m: Movement) => /^Order .+ · /.test(m.note) || m.id.startsWith("shopify-");
const isSquare = (m: Movement) => m.who === "Square" || m.note.startsWith("Square sale");

/** Revenue, units and orders per channel in a period, biggest first */
export function salesByChannel(movements: Movement[], sales: SalesOrder[], products: Product[], from: string, to: string): ChannelTotal[] {
  const totals = new Map<string, ChannelTotal>();
  const add = (channel: string, revenue: number, units: number, orders: number) => {
    const t = totals.get(channel) ?? { channel, label: CHANNEL_LABELS[channel] ?? channel, revenue: 0, units: 0, orders: 0 };
    totals.set(channel, { ...t, revenue: t.revenue + revenue, units: t.units + units, orders: t.orders + orders });
  };

  for (const o of sales) {
    if (o.status !== "shipped" || !within(o.shippedAt, from, to)) continue;
    const kept = o.lines.map((l) => ({ ...l, qty: l.qty - (l.returned ?? 0) }));
    add(o.channel, kept.reduce((n, l) => n + l.qty * l.price, 0), kept.reduce((n, l) => n + l.qty, 0), 1);
  }

  const price = new Map(products.map((p) => [p.id, p.price ?? 0]));
  const squareSales = new Set<string>();
  for (const m of movements) {
    if (m.kind !== "out" || m.reason !== SOLD || !within(m.at, from, to) || fromOrder(m)) continue;
    const square = isSquare(m);
    // One Square order can be several movements (sq-<order>-<line>); count the order once
    const sale = square ? m.id.split("-").slice(0, 2).join("-") : m.id;
    const first = !squareSales.has(sale);
    squareSales.add(sale);
    add(square ? "Square" : "In store", m.qty * (price.get(m.productId ?? "") ?? 0), m.qty, first ? 1 : 0);
  }
  return [...totals.values()].sort((a, b) => b.revenue - a.revenue || b.units - a.units);
}

/** Products sold the most in a period, by sales value (selling price, or cost when there's no price) */
export function bestSellers(movements: Movement[], products: Product[], from: string, to: string, limit = 5): BestSeller[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const totals = new Map<string, BestSeller>();
  for (const m of movements) {
    if (m.kind !== "out" || m.reason !== SOLD || !m.productId || !within(m.at, from, to)) continue;
    const p = byId.get(m.productId);
    const t = totals.get(m.productId) ?? { id: m.productId, name: p?.name ?? m.product, unit: p?.unit ?? m.unit, units: 0, revenue: 0 };
    totals.set(m.productId, { ...t, units: t.units + m.qty, revenue: t.revenue + m.qty * (p?.price ?? p?.unitCost ?? m.unitCost ?? 0) });
  }
  return [...totals.values()].sort((a, b) => b.revenue - a.revenue).slice(0, limit);
}

/**
 * Stock that hasn't gone out at all (sold, used or thrown away) in `days` days, most money tied up first.
 * Moving stock between locations doesn't count as going out.
 */
export function quietStock(products: DerivedProduct[], movements: Movement[], today: string, days = QUIET_DAYS): QuietProduct[] {
  const lastOut = new Map<string, string>();
  for (const m of movements) {
    if (m.kind !== "out" || !m.productId || m.reason === TRANSFER) continue;
    const d = day(m.at);
    if (!lastOut.has(m.productId) || d > lastOut.get(m.productId)!) lastOut.set(m.productId, d);
  }
  return products
    .filter((p) => !p.bundle && p.qty > 0)
    .filter((p) => {
      const last = lastOut.get(p.id);
      return !last || daysBetween(last, today) >= days;
    })
    .map((p) => ({ id: p.id, name: p.name, qty: p.qty, unit: p.unit, value: p.valueNum, lastOut: lastOut.get(p.id) ?? null }))
    .sort((a, b) => b.value - a.value);
}
