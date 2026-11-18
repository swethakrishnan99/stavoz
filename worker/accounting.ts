// What Stavoz sends to accounting software (QuickBooks now, Xero next): received supplier deliveries
// become bills, and finished customer orders become sales. Pure functions, so they're easy to test;
// each accounting app turns these into its own format.

export type Channel = "Manual" | "Shopify" | "Square" | "WooCommerce" | "Etsy";

/** A finished supplier order, as the app keeps it in the "orders" collection under "done-<po>-<product>" */
export interface DoneOrder {
  po: number;
  productId: string;
  item: string;
  supplier: string;
  qty: number;
  unit: string;
  total: number;
  received?: number;
  closedAt?: string;
  outcome?: "received" | "cancelled";
}

/** A customer order, as the app keeps it in the "sales" collection */
export interface SaleRecord {
  id: string;
  number: string;
  channel: Channel;
  customer: string;
  at: string;
  status: "toPack" | "packed" | "shipped" | "cancelled";
  shippedAt?: string;
  lines: { productId: string; name: string; qty: number; price: number; returned?: number }[];
}

export interface AccountingSettings {
  since: string; // YYYY-MM-DD: nothing earlier is sent
  bills: boolean; // send received supplier deliveries as bills
  channels: Channel[]; // send finished orders from these as sales
  billAccount?: string; // the accounting app's account bills go to (inventory or cost of goods)
  incomeAccount?: string; // the account sales go to
  salesTax?: string; // tax code on sales lines (needed outside the US when sales tax is on)
  purchaseTax?: string; // tax code on bill lines
}

/** Orders on Shopify, Square and the like usually reach accounting through those apps already, so only orders entered in Stavoz are sent at first */
export const DEFAULT_CHANNELS: Channel[] = ["Manual"];

export interface DocLine {
  productId: string;
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

export interface AccountingDoc {
  key: string; // "bill:1046" or "sale:<id>": sent once, remembered by this key
  kind: "bill" | "sale";
  number: string; // shown in the accounting app, short
  date: string; // YYYY-MM-DD
  contact: string; // supplier or customer
  lines: DocLine[];
  note: string;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Received supplier deliveries, one bill per purchase order */
export function billsFrom(orders: DoneOrder[], since: string): AccountingDoc[] {
  const byPo = new Map<number, DoneOrder[]>();
  for (const o of orders) {
    if (o.outcome !== "received" || !o.closedAt || o.closedAt.slice(0, 10) < since) continue;
    byPo.set(o.po, [...(byPo.get(o.po) ?? []), o]);
  }
  const bills: AccountingDoc[] = [];
  for (const [po, items] of byPo) {
    const lines = items
      .map((o) => {
        const qty = o.received ?? o.qty;
        const unitPrice = o.qty > 0 ? o.total / o.qty : 0;
        return { productId: o.productId, name: o.item, qty, unit: o.unit, unitPrice: cents(unitPrice), amount: cents(qty * unitPrice) };
      })
      .filter((l) => l.qty > 0);
    if (!lines.length) continue;
    const date = items.map((o) => o.closedAt!.slice(0, 10)).sort().at(-1)!;
    bills.push({ key: `bill:${po}`, kind: "bill", number: `PO-${po}`, date, contact: items[0].supplier || "Supplier", lines, note: `Stavoz purchase order #${po}` });
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date));
}

/** Shipped or delivered customer orders from the chosen channels, less anything returned */
export function salesFrom(sales: SaleRecord[], channels: Channel[], since: string): AccountingDoc[] {
  const docs: AccountingDoc[] = [];
  for (const s of sales) {
    if (s.status !== "shipped" || !channels.includes(s.channel)) continue;
    const date = (s.shippedAt ?? s.at).slice(0, 10);
    if (date < since) continue;
    const lines = s.lines
      .map((l) => ({ productId: l.productId, name: l.name, qty: l.qty - (l.returned ?? 0), unit: "", unitPrice: l.price, amount: cents((l.qty - (l.returned ?? 0)) * l.price) }))
      .filter((l) => l.qty > 0);
    if (!lines.length) continue;
    const number = s.number.replace(/^#/, "");
    docs.push({ key: `sale:${s.id}`, kind: "sale", number: `S-${number}`.slice(0, 21), date, contact: s.customer, lines, note: `Stavoz order ${s.number} (${s.channel}) for ${s.customer}` });
  }
  return docs.sort((a, b) => a.date.localeCompare(b.date));
}

/** Everything still to send: new ones first, then ones that failed before (so one stuck document can't hold up the rest) */
export function toSend(orders: DoneOrder[], sales: SaleRecord[], settings: AccountingSettings, sent: Record<string, string>, failed: Record<string, string>): AccountingDoc[] {
  const docs = [...(settings.bills ? billsFrom(orders, settings.since) : []), ...salesFrom(sales, settings.channels, settings.since)].filter((d) => !sent[d.key]);
  return [...docs.filter((d) => !failed[d.key]), ...docs.filter((d) => failed[d.key])];
}

/** "PO #1046 from Prairie Mills" or "Order #1042 for Ana" */
export const docLabel = (d: Pick<AccountingDoc, "kind" | "number" | "contact">) => (d.kind === "bill" ? `PO #${d.number.slice(3)} from ${d.contact}` : `Order #${d.number.slice(2)} for ${d.contact}`);
