// Ask Stavoz: the summary of the business sent with each question (worker/assistant.ts answers it).
// Everything comes from what the app already has; the most useful products come first, and the summary
// stops before MAX_CHARS so a big catalogue still fits. No customer names, addresses or emails are sent.
import { addDays } from "./dates";
import { TRANSFER } from "./alerts";
import type { Forecast } from "./forecast";
import type { Business, DerivedProduct, Movement, PurchaseOrder, SalesOrder, Summary, Supplier } from "../types";

/** The server keeps 20,000 characters; this leaves room to spare */
export const MAX_CHARS = 18_000;
const DAYS = 30;

export interface AssistantInput {
  business: Business;
  summary: Summary;
  products: DerivedProduct[];
  movements: Movement[];
  forecasts: Record<string, Forecast>;
  orders: Record<string, PurchaseOrder>;
  suppliers: Supplier[];
  sales: SalesOrder[];
}

const num = (n: number) => String(Math.round(n * 100) / 100);
const amount = (n: number | undefined) => (n === undefined || n === null ? "-" : n.toFixed(2));

/** What came in and went out of each product over the last 30 days (moves between locations left out) */
export function lastDays(movements: Movement[], today: string, days = DAYS) {
  const from = addDays(today, -(days - 1));
  const out = new Map<string, { sold: number; used: number; received: number }>();
  for (const m of movements) {
    if (!m.productId || m.at.slice(0, 10) < from || m.reason === TRANSFER || m.kind === "count") continue;
    const t = out.get(m.productId) ?? { sold: 0, used: 0, received: 0 };
    if (m.kind === "in") t.received += m.qty;
    else if (m.reason === "Sold") t.sold += m.qty;
    else t.used += m.qty;
    out.set(m.productId, t);
  }
  return out;
}

export function buildContext(input: AssistantInput, today: string): string {
  const { business, summary, products, movements, forecasts, orders, suppliers, sales } = input;
  const moved = lastDays(movements, today);
  const rank = (p: DerivedProduct) => (p.status === "out" ? 0 : p.status === "low" ? 1 : forecasts[p.id] ? 2 : 3);
  const busy = (p: DerivedProduct) => {
    const t = moved.get(p.id);
    return t ? t.sold + t.used + t.received : 0;
  };
  const sorted = [...products].sort((a, b) => rank(a) - rank(b) || busy(b) - busy(a) || a.name.localeCompare(b.name));

  const head = [
    `Business: ${business.name}${business.type ? ` (${business.type})` : ""}. Prices and costs in ${business.currency || "CAD"}. Today is ${today}.`,
    `Totals: ${summary.products} products, stock value ${summary.stockValue}, ${summary.low} low, ${summary.out} out of stock.`,
  ];

  const openOrders = Object.values(orders).sort((a, b) => a.due.localeCompare(b.due));
  const tail: string[] = [];
  if (openOrders.length)
    tail.push(
      "",
      "Open purchase orders (PO | product | qty | supplier | due | total):",
      ...openOrders.slice(0, 40).map((o) => `- PO #${o.po} | ${o.item} | ${num(o.qty)} ${o.unit} | ${o.supplier || "-"} | ${o.due} | ${amount(o.total)}`),
    );
  const waiting = sales.filter((s) => s.status === "toPack" || s.status === "packed");
  if (sales.length)
    tail.push("", `Customer orders: ${waiting.length} waiting to pack or ship, ${sales.length} in total.`, ...waiting.slice(0, 15).map((s) => `- #${s.number} | ${s.at.slice(0, 10)} | ${s.status} | ${s.lines.map((l) => `${num(l.qty)} × ${l.name}`).join(", ")}`));
  if (suppliers.length)
    tail.push("", "Suppliers (name | usual days to deliver | email saved):", ...suppliers.slice(0, 40).map((s) => `- ${s.name} | ${s.leadDays} | ${s.email ? "yes" : "no"}`));
  const recent = movements.slice(0, 25);
  if (recent.length)
    tail.push("", "Latest stock movements, newest first (date | product | in/out/count | qty | reason):", ...recent.map((m) => `- ${m.at.slice(0, 10)} | ${m.product} | ${m.kind} | ${num(m.qty)} ${m.unit} | ${m.reason}`));

  const intro = [
    ...head,
    "",
    `Products, most urgent first (name | SKU | on hand | reorder at | status | unit cost | price | category | location | supplier | last ${DAYS} days: sold / used / received | per day | runs out | order by | on order):`,
  ];
  let size = [...intro, ...tail].join("\n").length + 100;
  const lines: string[] = [];
  for (const p of sorted) {
    const t = moved.get(p.id);
    const f = forecasts[p.id];
    const o = orders[p.id];
    const line = [
      `- ${p.name}`,
      p.id,
      `${num(p.qty)} ${p.unit}`,
      num(p.reorder),
      p.status,
      amount(p.unitCost),
      amount(p.price),
      p.cat,
      p.loc || "-",
      p.supplier || "-",
      t ? `${num(t.sold)} / ${num(t.used)} / ${num(t.received)}` : "0 / 0 / 0",
      f ? num(f.perDay) : "-",
      f ? f.runsOut : "-",
      f ? f.orderBy : "-",
      o ? `PO #${o.po}, ${num(o.qty)} due ${o.due}` : "-",
    ].join(" | ");
    if (size + line.length + 1 > MAX_CHARS) break;
    lines.push(line);
    size += line.length + 1;
  }
  const left = sorted.length - lines.length;
  if (left > 0) lines.push(`(${left} more products not listed: they're in stock and haven't moved lately)`);
  return [...intro, ...lines, ...tail].join("\n");
}

/** Answers come back as short sentences or "- " lines: groups them so lines become a list */
export function paragraphs(text: string): ({ list: false; text: string } | { list: true; items: string[] })[] {
  const out: ({ list: false; text: string } | { list: true; items: string[] })[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/\*\*(.+?)\*\*/g, "$1");
    if (!line) continue;
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const last = out.at(-1);
    if (item) {
      if (last?.list) last.items.push(item[1]);
      else out.push({ list: true, items: [item[1]] });
    } else out.push({ list: false, text: line });
  }
  return out;
}
