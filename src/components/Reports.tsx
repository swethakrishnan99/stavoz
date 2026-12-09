import { Download, FileSpreadsheet, Truck } from "lucide-react";
import Button from "./Button";
import TablePager from "./TablePager";
import StatCard, { OutOfStockAlert } from "./StatCard";
import { PAGE_SIZES, pageOf } from "../lib/paging";
import PageHeader from "./PageHeader";
import StatusChip from "./StatusChip";
import { useState } from "react";
import { money, suggestedOrder } from "../lib/sampleData";
import { PERIODS, buildReport, chartTop, type Bucket, type ProductTotal } from "../lib/reports";
import type { ReactNode } from "react";
import { clockTime, dayLabel, monthDay, todayISO } from "../lib/dates";
import { QUIET_DAYS, bestSellers, quietStock, salesByChannel } from "../lib/channels";
import { useInventory } from "../state/inventoryContext";
import { downloadCsv } from "../lib/csv";

const short = (n: number) => money(n).replace(/\.\d\d$/, ""); // whole dollars for axis and bar labels

interface CardProps {
  id: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

function Card({ id, title, subtitle, action, children, className = "" }: CardProps) {
  return (
    <section aria-labelledby={id} className={`bg-card border border-line rounded-[20px] p-5 ${className}`}>
      <div className="box-head flex justify-between items-start gap-3">
        <div>
          <h2 id={id} className="text-lg font-bold">{title}</h2>
          {subtitle && <p className="text-[13px] text-muted mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function FlowChart({ buckets, unit }: { buckets: Bucket[]; unit: "day" | "week" }) {
  const top = chartTop(buckets);
  return (
    <>
      <div className="flex gap-4 text-[13px] text-muted mb-3" aria-hidden="true">
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-navy" />Stock in</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#8a94a8]" />Stock out</span>
      </div>
      <div className="flex gap-2" aria-hidden="true">
        <div className="flex flex-col justify-between h-[200px] text-[11px] text-muted text-right w-11 -my-1.5">
          {[4, 3, 2, 1, 0].map((i) => (
            <span key={i}>{short((top * i) / 4)}</span>
          ))}
        </div>
        <div className="flex-1 min-w-0">
          <div className="relative flex items-end gap-2 sm:gap-4 h-[200px] border-b border-line">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${i * 25}%` }} />
            ))}
            {buckets.map((b) => (
              <div key={b.key} className="relative flex-1 h-full flex items-end justify-center gap-1">
                <div className="w-full max-w-6 bg-navy rounded-t bar-rise" style={{ height: `${(b.in / top) * 100}%` }} title={`${b.label}: ${money(b.in)} in`} />
                <div className="w-full max-w-6 bg-[#8a94a8] rounded-t bar-rise" style={{ height: `${(b.out / top) * 100}%` }} title={`${b.label}: ${money(b.out)} out`} />
              </div>
            ))}
          </div>
          <div className="flex gap-2 sm:gap-4 mt-2 text-xs text-muted">
            {buckets.map((b) => (
              <div key={b.key} className="flex-1 text-center">{b.label}</div>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>Value of stock in and out per {unit}, at cost</caption>
        <thead>
          <tr><th scope="col">{unit === "day" ? "Day" : "Week of"}</th><th scope="col">Stock in</th><th scope="col">Stock out</th></tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}><th scope="row">{b.label}</th><td>{money(b.in)}</td><td>{money(b.out)}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

type BarRow = ProductTotal & { sortBy: number };

interface BarListProps {
  rows: BarRow[];
  value: (row: BarRow) => string;
  empty: string;
  tone?: string;
}

function BarList({ rows, value, empty, tone = "bg-navy" }: BarListProps) {
  if (rows.length === 0) return <p className="text-sm text-muted py-4">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.sortBy));
  return (
    <div className="flex flex-col gap-3.5">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="flex justify-between gap-3 text-sm mb-1.5">
            <span className="font-medium min-w-0 truncate">{r.name}</span>
            <span className="font-semibold whitespace-nowrap">{value(r)}</span>
          </div>
          <div className="h-2.5 bg-cream rounded-md overflow-hidden">
            <div className={`h-2.5 rounded-md ${tone}`} style={{ width: `${(r.sortBy / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function TopItems({ used, wasted }: { used: ProductTotal[]; wasted: ProductTotal[] }) {
  const [view, setView] = useState<"used" | "wasted">("used");
  const tabs = [
    ["used", "Used"],
    ["wasted", "Wasted"],
  ] as const;
  return (
    <Card
      id="top-h"
      title="Top items"
      subtitle={view === "used" ? "Used in production or sold, by value" : "Damaged or expired, by value"}
      action={
        <div role="group" aria-label="Show" className="flex p-1 rounded-full bg-white border border-line">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={`h-8 px-3.5 rounded-full text-sm font-semibold cursor-pointer transition-colors ${
                view === key ? "bg-navy text-white" : "text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {view === "used" ? (
        <BarList
          rows={used.map((r) => ({ ...r, sortBy: r.value }))}
          value={(r) => `${r.qty.toLocaleString()} ${r.unit} · ${short(r.value)}`}
          empty="Nothing used or sold in this period."
        />
      ) : (
        <BarList
          rows={wasted.map((r) => ({ ...r, sortBy: r.value }))}
          value={(r) => `${r.qty} ${r.unit} · ${money(r.value)}`}
          empty="Nothing thrown away in this period."
          tone="bg-accent"
        />
      )}
    </Card>
  );
}

export default function Reports({ onOrderBySupplier }: { onOrderBySupplier: () => void }) {
  const { movements, products, summary, reorderList, orders, can, categoryValues, sales } = useInventory();
  const [periodId, setPeriodId] = useState("4w");
  const period = PERIODS.find((p) => p.id === periodId) ?? PERIODS[0];
  const report = buildReport(movements, products, period, todayISO());
  const range = `${monthDay(report.from)} – ${monthDay(report.to)}`;
  const outCount = products.filter((p) => p.status === "out").length;
  const channels = salesByChannel(movements, sales, products, report.from, report.to);
  const salesTotal = channels.reduce((n, c) => n + c.revenue, 0);
  const best = bestSellers(movements, products, report.from, report.to);
  const quiet = quietStock(products, movements, todayISO());
  const quietValue = quiet.reduce((n, q) => n + q.value, 0);

  const exports = [
    {
      title: "Inventory valuation",
      hint: "Every product with quantity, location and value",
      run: () =>
        downloadCsv(
          "stavoz-inventory.csv",
          ["SKU", "Product", "Category", "Location", "On hand", "Unit", "Reorder at", "Value"],
          products.map((p) => [p.id, p.name, p.cat, p.loc, p.qty, p.unit, p.reorder, p.value])
        ),
    },
    {
      title: "Movement history",
      hint: "All stock in, stock out and counts",
      run: () =>
        downloadCsv(
          "stavoz-movements.csv",
          ["Date", "Time", "Type", "Quantity", "Unit", "Product", "Reason", "Location", "By"],
          movements.map((m) => [m.at.slice(0, 10), clockTime(m.at), m.kind, m.kind === "out" ? -m.qty : m.qty, m.unit, m.product, m.reason, m.loc, m.who])
        ),
    },
    {
      title: "Reorder list",
      hint: "Low and out-of-stock items with suggested order",
      run: exportReorder,
    },
    {
      title: "Sales by channel",
      hint: `${period.label}: revenue, orders and units per channel`,
      run: () =>
        downloadCsv(
          "stavoz-sales-by-channel.csv",
          ["Channel", "Revenue", "Orders or sales", "Units"],
          channels.map((c) => [c.label, c.revenue.toFixed(2), c.orders, c.units])
        ),
    },
  ];

  const [reorderPageNo, setReorderPage] = useState(1);
  const [reorderSize, setReorderSize] = useState(PAGE_SIZES[0]);
  const { current: reorderCurrent, rows: reorderPage } = pageOf(reorderList, reorderPageNo, reorderSize);

  function exportReorder() {
    downloadCsv(
      "stavoz-reorder.csv",
      ["Product", "Location", "On hand", "Reorder at", "Suggested order"],
      reorderList.map((i) => [i.name, i.loc, i.left, i.reorder, suggestedOrder(i)])
    );
  }

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
      <PageHeader title="Reports" subtitle={`${period.label} · ${range} · values at cost`}>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <span className="sr-only sm:not-sr-only">Period</span>
          <select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink"
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>
      </PageHeader>

      <OutOfStockAlert
        count={outCount}
        onSee={() => document.getElementById("reorder-h")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      />

      <section aria-label="Summary" className="anim-stagger grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Stock value now" value={summary.stockValue} note="at cost, CAD" />
        <StatCard label="Stock in" value={`+${short(report.valueIn)}`} note={`${report.unitsIn.toLocaleString()} units · deliveries and baking`} />
        <StatCard label="Stock out" value={`−${short(report.valueOut)}`} note={`${report.unitsOut.toLocaleString()} units · used, sold and wasted`} />
        <StatCard
          label="Waste"
          tone="danger"
          value={money(report.wasteValue)}
          note={report.topWaste[0] ? `${report.wasteUnits} units · most from ${report.topWaste[0].name.split(",")[0].toLowerCase()}` : "nothing thrown away"}
        />
      </section>

      <div className="anim-stagger grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)] gap-4 items-stretch">
        <Card id="flow-h" title={`Stock in vs out per ${period.bucket}`} subtitle="Value at cost">
          <FlowChart buckets={report.buckets} unit={period.bucket} />
        </Card>
        <TopItems used={report.topUsed} wasted={report.topWaste} />
      </div>

      <div className="anim-stagger grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <Card id="channel-h" title="Sales by channel" subtitle={salesTotal > 0 ? `${money(salesTotal)} in this period, at the price sold for` : "At the price sold for"}>
          {channels.length === 0 ? (
            <p className="text-sm text-muted py-4">No sales in this period. Sales recorded on products, Square sales and shipped orders show up here.</p>
          ) : (
            <div className="flex flex-col gap-3.5">
              {channels.map((c) => {
                const share = salesTotal > 0 ? Math.round((c.revenue / salesTotal) * 100) : 0;
                return (
                  <div key={c.channel}>
                    <div className="flex justify-between gap-3 text-sm mb-1.5">
                      <span className="font-medium min-w-0 truncate">
                        {c.label} <span className="text-muted font-normal">· {share === 0 && c.revenue > 0 ? "under 1" : share}%</span>
                      </span>
                      <span className="font-semibold whitespace-nowrap">{money(c.revenue)}</span>
                    </div>
                    <div className="h-2.5 bg-cream rounded-md overflow-hidden" role="img" aria-label={`${share}% of sales`}>
                      <div className="h-2.5 rounded-md bg-navy bar-grow" style={{ width: `${Math.max(share, 1)}%` }} />
                    </div>
                    <div className="mt-1 text-[13px] text-muted">
                      {c.orders.toLocaleString()} {c.channel === "In store" || c.channel === "Square" ? (c.orders === 1 ? "sale" : "sales") : c.orders === 1 ? "order" : "orders"} · {c.units.toLocaleString()} units
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        <Card id="best-h" title="Best sellers" subtitle="By sales value in this period">
          <BarList
            rows={best.map((b) => ({ ...b, value: b.revenue, qty: b.units, sortBy: b.revenue }))}
            value={(r) => `${r.qty.toLocaleString()} ${r.unit} · ${short(r.value)}`}
            empty="Nothing sold in this period."
            tone="bg-success"
          />
        </Card>
      </div>

      <Card
        id="quiet-h"
        title="Not moving"
        subtitle={quiet.length ? `Nothing sold or used in ${QUIET_DAYS} days · ${money(quietValue)} tied up at cost` : `Everything has sold or been used in the last ${QUIET_DAYS} days`}
      >
        {quiet.length === 0 ? (
          <p className="text-sm text-muted py-2">Nice: no stock is sitting still.</p>
        ) : (
          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full sm:min-w-[480px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col" className="py-2 font-semibold">Product</th>
                  <th scope="col" className="py-2 px-3 font-semibold text-right">On hand</th>
                  <th scope="col" className="hidden sm:table-cell py-2 px-3 font-semibold">Last went out</th>
                  <th scope="col" className="py-2 font-semibold text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {quiet.slice(0, 8).map((q) => (
                  <tr key={q.id} className="border-t border-line-soft">
                    <td className="py-3 font-semibold">
                      {q.name}
                      <span className="sm:hidden block text-[13px] font-normal text-muted">Last went out: {q.lastOut ? dayLabel(q.lastOut) : "not in the history"}</span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      {q.qty} {q.unit}
                    </td>
                    <td className="hidden sm:table-cell py-3 px-3 text-muted">{q.lastOut ? dayLabel(q.lastOut) : "Not in the history"}</td>
                    <td className="py-3 text-right font-semibold">{money(q.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {quiet.length > 8 && <p className="pt-3 text-[13px] text-muted">And {quiet.length - 8} more. A sale, discount or smaller next order would free up the cash.</p>}
          </div>
        )}
      </Card>

      <Card id="val-h" title="Stock value by category" subtitle="On your shelves now, at cost">
        <div className="grid sm:grid-cols-2 gap-x-10 gap-y-3">
          {categoryValues.map((c) => (
            <div key={c.name} className="grid grid-cols-[110px_minmax(0,1fr)_84px] gap-3 items-center text-[13px]">
              <div className="font-medium truncate">{c.name}</div>
              <div className="h-2 bg-cream rounded-full overflow-hidden" role="img" aria-label={`${c.pct}% of the largest category`}>
                <div className="h-2 bg-navy rounded-full bar-grow" style={{ width: `${c.pct}%` }} />
              </div>
              <div className="font-semibold text-right">{c.value}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card
        id="reorder-h"
        title="Reorder list"
        action={
          <div className="flex flex-wrap gap-2">
            {can("order") && reorderList.some((i) => !orders[i.id]) && (
              <Button className="px-3.5 text-sm" onClick={onOrderBySupplier}>
                <Truck className="w-4 h-4" />
                Order by supplier
              </Button>
            )}
            <Button className="px-3.5 text-sm" onClick={exportReorder}>
              <Download className="w-4 h-4" />
              Export
            </Button>
          </div>
        }
      >
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full sm:min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th scope="col" className="py-2 font-semibold">Product</th>
                <th scope="col" className="hidden sm:table-cell py-2 px-3 font-semibold">Location</th>
                <th scope="col" className="py-2 px-3 font-semibold text-right">On hand</th>
                <th scope="col" className="hidden sm:table-cell py-2 px-3 font-semibold text-right">Reorder at</th>
                <th scope="col" className="py-2 px-3 font-semibold">Status</th>
                <th scope="col" className="py-2 font-semibold text-right">Suggested order</th>
              </tr>
            </thead>
            <tbody>
              {reorderPage.map((i) => (
                <tr key={i.id} className="border-t border-line-soft">
                  <td className="py-3 font-semibold">
                    {i.name}
                    <span className="sm:hidden block text-[13px] font-normal text-muted">
                      {i.loc} · reorder at {i.reorder}
                    </span>
                  </td>
                  <td className="hidden sm:table-cell py-3 px-3">{i.loc}</td>
                  <td className="py-3 px-3 text-right">{i.left}</td>
                  <td className="hidden sm:table-cell py-3 px-3 text-right text-muted">{i.reorder}</td>
                  <td className="py-3 px-3"><StatusChip status={i.status} label={i.status === "out" ? "Out" : "Low"} /></td>
                  <td className="py-3 text-right font-semibold">{suggestedOrder(i)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {reorderList.length > PAGE_SIZES[0] && (
          <div className="-mx-5 -mb-5 mt-2">
            <TablePager
              total={reorderList.length}
              page={reorderCurrent}
              pageSize={reorderSize}
              onPage={setReorderPage}
              onPageSize={(n) => {
                setReorderSize(n);
                setReorderPage(1);
              }}
            />
          </div>
        )}
      </Card>

      <Card id="dl-h" title="Downloads">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
          {exports.map((e) => (
            <button
              key={e.title}
              type="button"
              onClick={e.run}
              className="flex items-center gap-3 p-4 rounded-xl border border-input text-left hover:bg-line-soft cursor-pointer"
            >
              <span className="w-10 h-10 shrink-0 rounded-[10px] bg-line-soft text-navy-700 flex items-center justify-center">
                <FileSpreadsheet className="w-5 h-5" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-[15px]">{e.title} (CSV)</span>
                <span className="block text-[13px] text-muted">{e.hint}</span>
              </span>
              <Download className="w-[18px] h-[18px] text-muted" />
            </button>
          ))}
        </div>
      </Card>
    </main>
  );
}
