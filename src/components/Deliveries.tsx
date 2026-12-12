import RecordChat from "./RecordChat";
import { Fragment, useState } from "react";
import { CalendarClock, Check, ExternalLink, PackageCheck, Truck } from "lucide-react";
import { History, Steps } from "./Timeline";
import Button from "./Button";
import PageHeader from "./PageHeader";
import StatCard from "./StatCard";
import ReceiveOrder from "./ReceiveOrder";
import { ChangeDue, ShipDelivery } from "./DeliveryDialogs";
import { money } from "../lib/sampleData";
import { addDays, dayLabel, daysBetween, shortDate, todayISO, when } from "../lib/dates";
import { inRange, matches, rangeDays, useView, type DateRange } from "../lib/listView";
import { PAGE_SIZES, pageOf } from "../lib/paging";
import ListTools, { StepDots } from "./ListTools";
import TablePager from "./TablePager";
import { arrivalText, byArrival, daysToGo, isLate, stageOf, steps, stillToCome, timeline, trackingUrl } from "../lib/deliveries";
import { useInventory } from "../state/inventoryContext";
import { orderQty } from "../lib/packs";
import type { PurchaseOrder } from "../types";

type Tab = "all" | "coming" | "received" | "cancelled";
const TAB_LABELS: Record<Tab, string> = { all: "All", coming: "Coming", received: "Received", cancelled: "Cancelled" };

function Tracking({ order }: { order: PurchaseOrder }) {
  if (!order.carrier) return null;
  const url = trackingUrl(order);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Truck className="w-4 h-4 text-muted" aria-hidden="true" />
      <span>
        {order.carrier}
        {order.tracking && <span className="text-muted"> · {order.tracking}</span>}
      </span>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
          Track parcel <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="sr-only">(opens {order.carrier})</span>
        </a>
      )}
    </p>
  );
}

/** Supplier orders: where each one is, from ordering until it arrives, and the ones that finished */
export default function Deliveries() {
  const { orders, pastOrders, products } = useInventory();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<DateRange>("any");
  const [custom, setCustom] = useState<{ from?: string; to?: string }>({});
  const [view, setView] = useView("deliveries");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[1]);
  const [opened, setOpened] = useState<string | null>(null);
  const [shipping, setShipping] = useState<PurchaseOrder | null>(null);
  const [redating, setRedating] = useState<PurchaseOrder | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const today = todayISO();

  const open = Object.values(orders).sort(byArrival);
  // Search and dates narrow every tab (by the day it was ordered); the counts on the tabs follow them
  const days = rangeDays(range, today, custom);
  const filtering = !!query.trim() || range !== "any";
  const keep = (o: PurchaseOrder) => inRange(o.placedAt ?? o.due, days) && matches(query, `#${o.po}`, o.po, o.item, o.supplier, o.carrier, o.tracking, o.note);
  const comingFound = open.filter(keep);
  const pastFound = pastOrders.filter(keep);
  const inTab = (t: Tab) => (t === "all" ? [...comingFound, ...pastFound] : t === "coming" ? comingFound : pastFound.filter((o) => o.outcome === t));
  const shown = inTab(tab);
  const count = (t: Tab) => inTab(t).length;
  const { current: shownPage, rows: paged } = pageOf(shown, page, pageSize);
  const keyOf = (o: PurchaseOrder) => `${o.po}-${o.productId}-${o.closedAt ?? ""}`;
  const refilter = <T,>(set: (v: T) => void) => (v: T) => (set(v), setPage(1));
  const late = open.filter((o) => isLate(o, today));
  const onTheWay = open.filter((o) => stageOf(o) === "shipped");
  const thisWeek = open.filter((o) => o.due >= today && o.due <= addDays(today, 7));
  const pending = open.reduce((n, o) => n + o.total * (stillToCome(o) / (o.qty || 1)), 0);

  /** The full delivery card (Cards view, and a List row opened up) */
  function card(o: PurchaseOrder, framed = true) {
    const product = products.find((p) => p.id === o.productId);
    const lateBy = -daysToGo(o, today);
    const closedDay = o.closedAt?.slice(0, 10);
    const took = o.placedAt && closedDay ? daysBetween(o.placedAt.slice(0, 10), closedDay) : null;
    const onTime = closedDay ? closedDay <= o.due : null;
    return (
      <section key={`${o.po}-${o.productId}-${o.closedAt ?? ""}`} aria-label={`PO #${o.po}, ${o.item}`} className={`flex flex-col gap-4 ${framed ? "bg-card border border-line rounded-[18px] p-5" : ""}`}>
        {framed ? (
          <div className="box-head mb-0! flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <h2 className="text-lg font-bold">
                PO #{o.po} <span className="font-normal text-muted">· {o.item}</span>
              </h2>
              <p className="text-[13px] text-muted">
                {orderQty(o)} · {money(o.total)} · from {o.supplier}
              </p>
            </div>
            {o.outcome ? (
              <span className={`text-[13px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${o.outcome === "received" ? "bg-success-100 text-success" : "bg-cream text-muted border border-line"}`}>
                {o.outcome === "received" ? "Received" : "Cancelled"}
              </span>
            ) : (
              <span
                className={`text-[13px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${
                  lateBy > 0 ? "bg-danger-100 text-danger" : daysToGo(o, today) <= 1 ? "bg-success-100 text-success" : "bg-white text-navy-700 border border-line"
                }`}
              >
                {arrivalText(o, today)}
              </span>
            )}
          </div>
        ) : (
          // Opened from a list row: the row already names the PO, product and arrival; only what it may hide
          <p className="xl:hidden text-[13px] text-muted">
            {orderQty(o)} · {money(o.total)} · from {o.supplier}
          </p>
        )}

        {o.outcome !== "cancelled" && <Steps steps={steps(o)} />}

        <div className="flex flex-col gap-1.5 text-sm">
          {!o.outcome && (
            <p className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-muted" aria-hidden="true" />
              Expected <strong>{shortDate(o.due)}</strong>
              {!!o.received && <span className="text-muted">· {stillToCome(o)} {o.unit} still to come</span>}
            </p>
          )}
          {o.outcome === "received" && (
            <p className="flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-muted" aria-hidden="true" />
              Arrived {when(o.closedAt)}
              {took !== null && <span className="text-muted">· took {took} {took === 1 ? "day" : "days"}</span>}
              {onTime !== null && <span className={onTime ? "text-success font-semibold" : "text-warning font-semibold"}>· {onTime ? "on time" : "late"}</span>}
            </p>
          )}
          {o.outcome === "cancelled" && <p className="text-muted">Cancelled {when(o.closedAt)}</p>}
          <Tracking order={o} />
        </div>

        <History events={timeline(o)} />
        <RecordChat conv={`po:${o.po}`} title={`PO #${o.po} · ${o.supplier}`} what="delivery" />

        {!o.outcome && (
          <div className="mt-auto flex flex-wrap items-center gap-2">
            <Button variant="primary" className="text-sm px-3.5" disabled={!product} onClick={() => setReceiving(o.productId)}>
              <PackageCheck className="w-4 h-4" /> Receive
            </Button>
            <Button className="text-sm px-3.5" onClick={() => setShipping(o)}>
              <Truck className="w-4 h-4" /> {o.shippedAt ? "Tracking" : "Mark shipped"}
            </Button>
            <Button className="text-sm px-3.5" onClick={() => setRedating(o)}>
              <CalendarClock className="w-4 h-4" /> New date
            </Button>
          </div>
        )}
      </section>
    );
  }

  /** One line per delivery; click it to open the full card underneath */
  function row(o: PurchaseOrder) {
    const key = keyOf(o);
    const isOpen = opened === key;
    const toggle = () => setOpened(isOpen ? null : key);
    const lateBy = -daysToGo(o, today);
    return (
      <Fragment key={key}>
        <tr onClick={toggle} className={`border-t border-line-soft cursor-pointer align-middle ${isOpen ? "bg-table-head/60" : "hover:bg-table-head/40"}`}>
          <td className="pl-5 px-3 py-3 whitespace-nowrap">
            <button type="button" aria-expanded={isOpen} onClick={(e) => (e.stopPropagation(), toggle())} className="font-bold text-left cursor-pointer hover:underline">
              PO #{o.po}
            </button>
            {o.placedAt && <span className="block text-[13px] text-muted">{dayLabel(o.placedAt.slice(0, 10))}</span>}
          </td>
          <td className="px-3 py-3">
            {o.item}
            <span className="block text-[13px] text-muted">{orderQty(o)}</span>
          </td>
          <td className="hidden lg:table-cell px-3 py-3">{o.supplier}</td>
          <td className="px-3 py-3 whitespace-nowrap">
            {o.outcome === "received" ? (
              <span className="text-[13px] font-semibold text-success">Arrived {dayLabel(o.closedAt!.slice(0, 10))}</span>
            ) : o.outcome === "cancelled" ? (
              <span className="text-[13px] font-semibold text-muted">Cancelled</span>
            ) : (
              <span className={`text-[13px] font-semibold ${lateBy > 0 ? "text-danger" : "text-ink"}`}>{arrivalText(o, today)}</span>
            )}
          </td>
          <td className="hidden xl:table-cell px-3 py-3 text-right font-semibold whitespace-nowrap">{money(o.total)}</td>
          <td className="hidden lg:table-cell px-3 py-3">{o.outcome === "cancelled" ? null : <StepDots steps={steps(o)} />}</td>
          <td className="px-3 py-2 pr-5 text-right" onClick={(e) => e.stopPropagation()}>
            {/* Opened: the card underneath has this button, so it isn't shown twice */}
            {!o.outcome && !isOpen && (
              <Button variant="primary" className="text-sm px-3 min-h-10 whitespace-nowrap" disabled={!products.some((p) => p.id === o.productId)} onClick={() => setReceiving(o.productId)}>
                Receive
              </Button>
            )}
          </td>
        </tr>
        {isOpen && (
          <tr className="bg-table-head/60">
            <td colSpan={7} className="px-4 pb-4">
              <div className="bg-card border border-line rounded-[14px] p-5">{card(o, false)}</div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  }

  const done = (message: string) => {
    setNotice(message);
    setShipping(null);
    setRedating(null);
    setReceiving(null);
  };

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
      <PageHeader title="Deliveries" subtitle="Supplier orders, from ordering until they arrive. Order more from a product's page or the dashboard." />

      {notice && (
        <p role="status" className="flex items-center gap-2 px-4 py-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          <Check className="w-4 h-4" strokeWidth={2.4} />
          {notice}
        </p>
      )}

      <section aria-label="Summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <StatCard label="Coming" value={open.length} note={`${money(pending)} still to arrive`} />
        <StatCard label="On the way" value={onTheWay.length} note="the supplier has sent them" />
        <StatCard label="Arriving this week" value={thisWeek.length} note="in the next 7 days" />
        <StatCard label="Late" value={late.length} note={late.length ? "past the expected date" : "nothing overdue"} />
      </section>

      <div role="tablist" aria-label="Deliveries" className="flex flex-wrap gap-2">
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => (setTab(t), setPage(1))}
            className={`h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
              tab === t ? "bg-navy border-navy text-white" : "bg-cream border-line text-ink hover:bg-line-soft"
            }`}
          >
            {TAB_LABELS[t]} <span className={tab === t ? "text-white/70" : "text-muted"}>{count(t)}</span>
          </button>
        ))}
      </div>

      <ListTools
        query={query}
        onQuery={refilter(setQuery)}
        placeholder="Search PO, product, supplier, tracking"
        range={range}
        onRange={refilter(setRange)}
        custom={custom}
        onCustom={refilter(setCustom)}
        view={view}
        onView={setView}
      />

      {shown.length === 0 ? (
        <p className="bg-card border border-line rounded-[18px] p-8 text-center text-muted">
          {filtering
            ? "No deliveries match your search or dates."
            : tab === "coming" || tab === "all"
              ? "Nothing on order. When you reorder a product, it shows up here until it arrives."
              : `No ${TAB_LABELS[tab].toLowerCase()} orders yet.`}
        </p>
      ) : (
        <div className={view === "list" ? "bg-card border border-line rounded-[18px] overflow-hidden" : "flex flex-col gap-4"}>
          {view === "list" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-table-head text-left text-[13px] text-muted">
                    <th scope="col" className="pl-5 px-3 py-3 font-semibold">PO</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Product</th>
                    <th scope="col" className="hidden lg:table-cell px-3 py-3 font-semibold">Supplier</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Arrives</th>
                    <th scope="col" className="hidden xl:table-cell px-3 py-3 font-semibold text-right">Total</th>
                    <th scope="col" className="hidden lg:table-cell px-3 py-3 font-semibold">Progress</th>
                    <th scope="col" className="px-3 py-3"><span className="sr-only">Next step</span></th>
                  </tr>
                </thead>
                <tbody>{paged.map((o) => row(o))}</tbody>
              </table>
            </div>
          ) : (
            <div className="anim-stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4">{paged.map((o) => card(o))}</div>
          )}
          {shown.length > PAGE_SIZES[0] && (
            <div className={view === "list" ? "" : "bg-card border border-line rounded-[18px] overflow-hidden"}>
              <TablePager
                total={shown.length}
                page={shownPage}
                pageSize={pageSize}
                onPage={(n) => (setPage(n), setOpened(null))}
                onPageSize={(n) => (setPageSize(n), setPage(1))}
                note={filtering || tab !== "all" ? ` (${open.length + pastOrders.length} in total)` : ""}
              />
            </div>
          )}
        </div>
      )}

      {shipping && <ShipDelivery order={shipping} onDone={done} onClose={() => setShipping(null)} />}
      {redating && <ChangeDue order={redating} onDone={done} onClose={() => setRedating(null)} />}
      {receiving && <ReceiveOrder productId={receiving} onDone={done} onClose={() => setReceiving(null)} />}
    </main>
  );
}
