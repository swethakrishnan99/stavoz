// Ask Stavoz as an agent: the model picks a tool (and its arguments), the app runs it on the data it already has,
// and the result goes back to the model to explain. The numbers always come from here, never from the model:
// it can't miscount stock or invent an order. Creating a purchase order always waits for the owner to tap Create.
import { addDays, daysBetween } from "./dates";
import { TRANSFER } from "./alerts";
import { leadDays } from "./purchaseOrder";
import { packOf, wholePacks } from "./packs";
import { suggestedOrder } from "./sampleData";
import type { DerivedProduct, Movement, Pack, PurchaseOrder, ReorderItem, Supplier } from "../types";

/** Weeks of history the forecast reads */
export const HISTORY_WEEKS = 8;
/** Less history than this and a product gets "not enough history yet" instead of a guess */
export const MIN_HISTORY_DAYS = 14;
export const MAX_DAYS = 60;
export const NO_SUPPLIER = "No supplier set";

export type AgentAction = { tool: "forecast"; days: number } | { tool: "draft_orders"; days?: number };

/** The model's reply as a tool call, if it is one (bare JSON, or JSON in a code block) */
export function parseAction(text: string): AgentAction | null {
  const raw = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  if (!raw.startsWith("{") || !raw.endsWith("}")) return null;
  let data: { tool?: unknown; days?: unknown };
  try {
    data = JSON.parse(raw) as { tool?: unknown; days?: unknown };
  } catch {
    return null;
  }
  const days = typeof data.days === "number" && Number.isFinite(data.days) ? Math.min(MAX_DAYS, Math.max(1, Math.round(data.days))) : undefined;
  if (data.tool === "forecast") return { tool: "forecast", days: days ?? 14 };
  if (data.tool === "draft_orders") return days ? { tool: "draft_orders", days } : { tool: "draft_orders" };
  return null;
}

export interface NeedRow {
  id: string;
  name: string;
  unit: string;
  supplier: string;
  perDay: number; // weighted: recent weeks count more
  trend: "up" | "down" | "flat";
  have: number;
  onOrder: number;
  runsOut: string | null; // YYYY-MM-DD at that pace, counting what's on order; null if it outlasts the period
  order: number; // to order today so it lasts the period (and the supplier's delivery time)
  lead: number;
  short?: number; // days of history, when too few to forecast
  made?: boolean; // made in-house from a recipe: to make, not to order
}

/**
 * Sales speed of each product from the last HISTORY_WEEKS weeks of movements (sold, used, wasted; not moves
 * between locations), the newest week counting most (weights 8, 7, … 1), and whether it's speeding up or slowing
 * down (the last 2 weeks against the 4 before).
 */
export function usage(movements: Movement[], today: string) {
  const from = addDays(today, -(HISTORY_WEEKS * 7 - 1));
  const weeks = new Map<string, number[]>();
  const first = new Map<string, string>();
  for (const m of movements) {
    if (!m.productId) continue;
    const day = m.at.slice(0, 10);
    if (day > today) continue;
    if (!first.has(m.productId) || day < first.get(m.productId)!) first.set(m.productId, day);
    if (m.kind !== "out" || m.reason === TRANSFER || day < from) continue;
    const w = Math.floor(daysBetween(day, today) / 7); // 0 = this week
    const row = weeks.get(m.productId) ?? Array<number>(HISTORY_WEEKS).fill(0);
    row[w] += m.qty;
    weeks.set(m.productId, row);
  }
  const out = new Map<string, { perDay: number; trend: NeedRow["trend"]; history: number }>();
  for (const [id, firstDay] of first) {
    const history = daysBetween(firstDay, today) + 1;
    const row = weeks.get(id);
    if (!row) {
      out.set(id, { perDay: 0, trend: "flat", history });
      continue;
    }
    const known = Math.min(HISTORY_WEEKS, Math.max(1, Math.ceil(history / 7))); // weeks the product existed
    let sum = 0;
    let weight = 0;
    for (let w = 0; w < known; w++) {
      const k = HISTORY_WEEKS - w;
      sum += row[w] * k;
      weight += k * 7;
    }
    const perDay = sum / weight;
    const recent = (row[0] + row[1]) / 14;
    const before = known >= 6 ? (row[2] + row[3] + row[4] + row[5]) / 28 : 0;
    const trend = before > 0 && recent > before * 1.25 ? "up" : before > 0 && recent < before * 0.8 ? "down" : "flat";
    out.set(id, { perDay, trend, history });
  }
  return out;
}

/** How much of each product is needed to last the next `days` days, counting what's on hand, on order, and each supplier's delivery time */
export function forecastNeeds(input: { products: DerivedProduct[]; movements: Movement[]; orders: Record<string, PurchaseOrder>; suppliers: Supplier[] }, today: string, days: number): NeedRow[] {
  const use = usage(input.movements, today);
  const rows: NeedRow[] = [];
  for (const p of input.products) {
    if (p.bundle) continue;
    const u = use.get(p.id);
    const open = input.orders[p.id];
    const onOrder = open ? Math.max(0, open.qty - (open.received ?? 0)) : 0;
    const have = Math.max(0, p.qty);
    const made = !!p.recipe;
    const base = { id: p.id, name: p.name, unit: p.unit, supplier: p.supplier || NO_SUPPLIER, have, onOrder, lead: made ? 0 : leadDays(input.suppliers, p.supplier ?? ""), ...(made && { made }) };
    if (!u || u.perDay <= 0) continue; // not selling: nothing to forecast
    if (u.history < MIN_HISTORY_DAYS) {
      rows.push({ ...base, perDay: u.perDay, trend: "flat", runsOut: null, order: 0, short: u.history });
      continue;
    }
    const lasts = (have + onOrder) / u.perDay;
    const need = Math.ceil(u.perDay * (days + base.lead) - have - onOrder);
    const order = need > 0 ? wholePacks(need, packOf(p)) : 0;
    rows.push({ ...base, perDay: u.perDay, trend: u.trend, runsOut: lasts < days + base.lead ? addDays(today, Math.floor(lasts)) : null, order });
  }
  // Items to order first (soonest to run out), then the rest, then the ones without enough history
  return rows.sort((a, b) => Number(!!a.short) - Number(!!b.short) || Number(b.order > 0) - Number(a.order > 0) || (a.runsOut ?? "9").localeCompare(b.runsOut ?? "9") || a.name.localeCompare(b.name));
}

export interface DraftLine {
  id: string;
  name: string;
  unit: string;
  qty: number;
  left: number;
  unitCost: number;
  pack?: Pack;
}
export interface Draft {
  supplier: string;
  lines: DraftLine[];
  due: string; // when it would arrive, if ordered today
}

/**
 * Purchase order drafts, one per supplier: everything low or out of stock (at least back above its reorder point),
 * plus, when `rows` come from a forecast, what's needed for the period. Items already on order are left out.
 */
export function draftOrders(input: { products: DerivedProduct[]; orders: Record<string, PurchaseOrder>; suppliers: Supplier[]; reorderList: ReorderItem[] }, today: string, rows: NeedRow[] = []): Draft[] {
  const want = new Map<string, number>();
  for (const i of input.reorderList) if (!input.orders[i.id]) want.set(i.id, suggestedOrder(i));
  for (const r of rows) if (r.order > 0 && !input.orders[r.id]) want.set(r.id, Math.max(r.order, want.get(r.id) ?? 0));
  const bySupplier = new Map<string, DraftLine[]>();
  for (const [id, qty] of want) {
    const p = input.products.find((x) => x.id === id);
    if (!p || p.bundle || p.recipe) continue; // made in-house, not ordered
    const s = p.supplier || NO_SUPPLIER;
    const line: DraftLine = { id, name: p.name, unit: p.unit, qty: wholePacks(qty, packOf(p)), left: p.qty, unitCost: p.unitCost, ...(packOf(p) && { pack: packOf(p) }) };
    bySupplier.set(s, [...(bySupplier.get(s) ?? []), line]);
  }
  return [...bySupplier.entries()]
    .sort(([a], [b]) => (a === NO_SUPPLIER ? 1 : b === NO_SUPPLIER ? -1 : a.localeCompare(b)))
    .map(([supplier, lines]) => ({ supplier, lines: lines.sort((a, b) => a.left - b.left || a.name.localeCompare(b.name)), due: addDays(today, leadDays(input.suppliers, supplier)) }));
}

export const draftTotal = (d: Pick<Draft, "lines">) => Math.round(d.lines.reduce((n, l) => n + l.qty * l.unitCost, 0) * 100) / 100;

/** The purchase order lines for a draft, as the rest of Stavoz places them */
export function toOrder(d: Draft, po: number): PurchaseOrder[] {
  return d.lines
    .filter((l) => l.qty > 0)
    .map((l) => ({
      po,
      productId: l.id,
      item: l.name,
      supplier: d.supplier,
      qty: l.qty,
      unit: l.unit,
      due: d.due,
      total: Math.round(l.qty * l.unitCost * 100) / 100,
      note: "Drafted by Ask Stavoz",
      ...(l.pack && l.qty % l.pack.size === 0 && { pack: l.pack }),
    }));
}

const round = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

/** What a tool found, in short lines for the model to explain (it sees no customer data) */
export function forecastFacts(rows: NeedRow[], days: number, today: string): string {
  const order = rows.filter((r) => r.order > 0 && !r.made);
  const make = rows.filter((r) => r.order > 0 && r.made);
  const lines = [
    `Forecast for the next ${days} days (until ${addDays(today, days)}). ${order.length} of ${rows.length} selling items need ordering${make.length ? `, and ${make.length} made in-house need making` : ""}.`,
    ...rows
      .slice(0, 25)
      .map((r) =>
        r.short
          ? `- ${r.name}: only ${r.short} days of history, no forecast`
          : `- ${r.name}: sells ${round(r.perDay)} ${r.unit}/day${r.trend === "up" ? ", selling faster lately" : r.trend === "down" ? ", selling slower lately" : ""}; has ${r.have}${r.onOrder ? `, ${r.onOrder} on order` : ""}; ${r.runsOut ? `runs out ${r.runsOut}` : "lasts the period"}; ${r.made ? "make" : "order"} ${r.order}`,
      ),
  ];
  return lines.join("\n");
}

export function draftFacts(drafts: Draft[]): string {
  if (!drafts.length) return "Nothing is low or needed: no purchase orders to draft.";
  const n = drafts.reduce((k, d) => k + d.lines.length, 0);
  return [
    `Drafted ${drafts.filter((d) => d.supplier !== NO_SUPPLIER).length} purchase orders covering ${n} items. They are NOT created yet: the owner reviews each and taps Create.`,
    ...drafts.map((d) => `- ${d.supplier}: ${d.lines.map((l) => `${l.qty} ${l.name}`).join(", ")}; total ${draftTotal(d).toFixed(2)}${d.supplier === NO_SUPPLIER ? " (no supplier set, so it can't be ordered until one is)" : ""}`),
  ].join("\n");
}
