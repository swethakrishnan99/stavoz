// Reorder forecasting: how fast each product goes, when it will run out, and when to order
// so the supplier's delivery arrives in time ("Order 40 by Fri").
import { addDays, daysBetween, monthDay, shortDate } from "./dates";
import { TRANSFER } from "./alerts";
import { leadDays } from "./purchaseOrder";
import { suggestedOrder } from "./sampleData";
import type { Movement, Product, PurchaseOrder, Supplier } from "../types";

/** Days of use to look back over */
export const WINDOW = 28;
/** An order covers this many days of use after it arrives */
export const COVER_DAYS = 14;
/** Products to order within this many days are listed as "order soon" */
export const SOON_DAYS = 7;

export interface Forecast {
  perDay: number; // average used or sold a day
  daysLeft: number; // how long what's on hand lasts at that speed
  runsOut: string; // YYYY-MM-DD
  lead: number; // supplier's days from ordering to delivery
  orderBy: string; // last day to order so it arrives before running out (may be in the past)
  late: boolean; // even ordering today, it runs out before the delivery comes
  qty: number; // how much to order today to last COVER_DAYS after it arrives
  made?: boolean; // made in-house from a recipe: "make", not "order"
}

/** Average use a day of each product over the last WINDOW days (sold, used, wasted; not moves between locations) */
export function dailyUse(movements: Movement[], today: string, window = WINDOW): Map<string, number> {
  const from = addDays(today, -(window - 1));
  const used = new Map<string, number>();
  const first = new Map<string, string>(); // first movement of each product, so new products aren't under-counted
  for (const m of movements) {
    if (!m.productId) continue;
    const day = m.at.slice(0, 10);
    if (day > today) continue;
    if (!first.has(m.productId) || day < first.get(m.productId)!) first.set(m.productId, day);
    if (m.kind === "out" && m.reason !== TRANSFER && day >= from) used.set(m.productId, (used.get(m.productId) ?? 0) + m.qty);
  }
  const perDay = new Map<string, number>();
  for (const [id, qty] of used) {
    const since = first.get(id)! > from ? first.get(id)! : from;
    const days = Math.max(7, daysBetween(since, today) + 1);
    perDay.set(id, qty / Math.min(window, days));
  }
  return perDay;
}

/** The forecast for one product, or null when it isn't being used */
export function forecastFor(p: Pick<Product, "qty" | "supplier">, perDay: number | undefined, lead: number, today: string): Forecast | null {
  if (!perDay || perDay <= 0) return null;
  const qty = Math.max(0, p.qty);
  const daysLeft = qty / perDay;
  const whole = Math.floor(daysLeft);
  return {
    perDay,
    daysLeft,
    runsOut: addDays(today, whole),
    lead,
    orderBy: addDays(today, Math.floor(daysLeft - lead)),
    late: daysLeft < lead,
    qty: Math.max(1, Math.ceil(perDay * (lead + COVER_DAYS) - qty)),
  };
}

/** Forecasts for every product that's being used (products in bundles have no stock of their own and are left out) */
export function forecastAll(products: Product[], movements: Movement[], suppliers: Supplier[], today: string): Record<string, Forecast> {
  const use = dailyUse(movements, today);
  const out: Record<string, Forecast> = {};
  for (const p of products) {
    if (p.bundle) continue;
    const f = forecastFor(p, use.get(p.id), leadDays(suppliers, p.supplier ?? ""), today);
    if (f) out[p.id] = p.recipe ? { ...f, made: true } : f;
  }
  return out;
}

/** Bought products that aren't low yet but should be ordered within SOON_DAYS, soonest first (already on order: left out) */
export function orderSoon<P extends Pick<Product, "id" | "qty" | "reorder">>(products: P[], forecasts: Record<string, Forecast>, orders: Record<string, PurchaseOrder>, today: string): P[] {
  return products
    .filter((p) => p.qty > p.reorder && !orders[p.id] && forecasts[p.id] && !forecasts[p.id].made && daysBetween(today, forecasts[p.id].orderBy) <= SOON_DAYS)
    .sort((a, b) => forecasts[a.id].orderBy.localeCompare(forecasts[b.id].orderBy));
}

/** "today", "tomorrow", "by Fri" or "by Nov 28" */
export function orderWhen(f: Pick<Forecast, "orderBy">, today: string): string {
  const days = daysBetween(today, f.orderBy);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return `by ${shortDate(f.orderBy).split(",")[0]}`;
  return `by ${monthDay(f.orderBy, today.slice(0, 4))}`;
}

/** "about 4 a day", "about 1 a week" */
export function speed(perDay: number, unit: string): string {
  if (perDay >= 1) return `about ${perDay >= 10 ? Math.round(perDay) : Math.round(perDay * 10) / 10} ${unit} a day`;
  const week = perDay * 7;
  return `about ${week >= 10 ? Math.round(week) : Math.max(0.1, Math.round(week * 10) / 10)} ${unit} a week`;
}

/** One line: "Order 40 by Fri · runs out Mon, Nov 23" */
export function forecastLine(f: Forecast, unit: string, today: string): string {
  const verb = f.made ? "Make" : "Order";
  if (f.daysLeft < 1) return `${verb} ${f.qty} ${unit} today · none left`;
  const order = `${verb} ${f.qty} ${unit} ${orderWhen(f, today)}`;
  const runs = daysBetween(today, f.runsOut) > 365 ? "lasts over a year" : `runs out ${daysBetween(today, f.runsOut) === 0 ? "today" : shortDate(f.runsOut)}`;
  return f.late && !f.made ? `${order} · runs out ${shortDate(f.runsOut)}, before a delivery arrives` : `${order} · ${runs}`;
}

/** How much to order: enough for the supplier's wait and COVER_DAYS after, and at least back above the reorder point */
export function orderAmount(item: { id: string; left: number; reorder: number }, forecasts: Record<string, Forecast>): number {
  const f = forecasts[item.id];
  return f ? Math.max(f.qty, item.reorder - item.left + 1) : suggestedOrder(item);
}

/** "5 days", "3 weeks", "4 months", "Over a year" */
export function lasts(daysLeft: number): string {
  const d = Math.floor(daysLeft);
  if (d < 1) return "Less than a day";
  if (d < 14) return `${d} ${d === 1 ? "day" : "days"}`;
  if (d < 60) return `${Math.round(d / 7)} weeks`;
  if (d < 365) return `${Math.round(d / 30)} months`;
  return "Over a year";
}

/** The note under "Lasts about" on a product page */
export function lastsNote(f: Forecast, unit: string, onOrder: boolean, today: string): string {
  const pace = speed(f.perDay, unit);
  if (onOrder) return `${pace} · on order`;
  const verb = f.made ? "make" : "order";
  if (f.late) return f.made ? `${pace} · make more today` : `${pace} · order today: it runs out before a delivery arrives`;
  if (daysBetween(today, f.orderBy) <= 30) return `${pace} · ${verb} ${f.qty} ${orderWhen(f, today)}`;
  return pace;
}
