import { useState } from "react";
import { CalendarClock, Check, ExternalLink, PackageCheck, Truck } from "lucide-react";
import Button from "./Button";
import PageHeader from "./PageHeader";
import StatCard from "./StatCard";
import ReceiveOrder from "./ReceiveOrder";
import { ChangeDue, ShipDelivery } from "./DeliveryDialogs";
import { money } from "../lib/sampleData";
import { addDays, clockTime, daysBetween, dayLabel, shortDate, todayISO } from "../lib/dates";
import { arrivalText, byArrival, daysToGo, isLate, stageOf, steps, stillToCome, timeline, trackingUrl } from "../lib/deliveries";
import { useInventory } from "../state/inventoryContext";
import type { PurchaseOrder } from "../types";

type Tab = "coming" | "received" | "cancelled";
const TAB_LABELS: Record<Tab, string> = { coming: "Coming", received: "Received", cancelled: "Cancelled" };

const when = (stamp?: string) => (stamp ? `${dayLabel(stamp.slice(0, 10))}${stamp.length > 10 ? `, ${clockTime(stamp)}` : ""}` : "");

/** Ordered → Shipped → Arrived, with when each happened */
function Steps({ order }: { order: PurchaseOrder }) {
  const all = steps(order);
  return (
    <ol className="grid grid-cols-3" aria-label="Progress">
      {all.map((s, i) => (
        <li key={s.label} className="relative flex flex-col items-center text-center gap-1.5 px-1">
          {i > 0 && <span aria-hidden="true" className={`absolute top-[11px] right-1/2 w-full h-[3px] -z-0 ${s.done ? "bg-success" : "bg-line"}`} />}
          <span
            aria-hidden="true"
            className={`relative z-10 w-6 h-6 rounded-full grid place-items-center border-2 ${s.done ? "bg-success border-success text-white" : "bg-white border-line text-transparent"}`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={3} />
          </span>
          <span className={`text-[13px] font-semibold ${s.done ? "text-ink" : "text-muted"}`}>
            {s.label}
            <span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span>
          </span>
          <span className="text-[12px] text-muted leading-tight min-h-[1em]">{s.at ? when(s.at) : ""}</span>
        </li>
      ))}
    </ol>
  );
}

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

function History({ order }: { order: PurchaseOrder }) {
  return (
    <details className="group text-sm">
      <summary className="min-h-11 flex items-center font-semibold text-navy-700 cursor-pointer select-none list-none">
        <span className="group-open:hidden">Show history</span>
        <span className="hidden group-open:inline">Hide history</span>
      </summary>
      <ol className="flex flex-col gap-2.5 border-l-2 border-line pl-4 ml-1">
        {timeline(order).map((e, i) => (
          <li key={i}>
            <span className="block">{e.what}</span>
            <span className="text-[13px] text-muted">
              {when(e.at) || "Before tracking was added"}
              {e.who ? ` · ${e.who}` : ""}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Supplier orders: where each one is, from ordering until it arrives, and the ones that finished */
export default function Deliveries() {
  const { orders, pastOrders, products } = useInventory();
  const [tab, setTab] = useState<Tab>("coming");
  const [shipping, setShipping] = useState<PurchaseOrder | null>(null);
  const [redating, setRedating] = useState<PurchaseOrder | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const today = todayISO();

  const open = Object.values(orders).sort(byArrival);
  const shown: PurchaseOrder[] = tab === "coming" ? open : pastOrders.filter((o) => o.outcome === tab);
  const count = (t: Tab) => (t === "coming" ? open.length : pastOrders.filter((o) => o.outcome === t).length);
  const late = open.filter((o) => isLate(o, today));
  const onTheWay = open.filter((o) => stageOf(o) === "shipped");
  const thisWeek = open.filter((o) => o.due >= today && o.due <= addDays(today, 7));
  const pending = open.reduce((n, o) => n + o.total * (stillToCome(o) / (o.qty || 1)), 0);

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
            onClick={() => setTab(t)}
            className={`h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
              tab === t ? "bg-navy border-navy text-white" : "bg-cream border-line text-ink hover:bg-line-soft"
            }`}
          >
            {TAB_LABELS[t]} <span className={tab === t ? "text-white/70" : "text-muted"}>{count(t)}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="bg-card border border-line rounded-[18px] p-8 text-center text-muted">
          {tab === "coming" ? "Nothing on order. When you reorder a product, it shows up here until it arrives." : `No ${TAB_LABELS[tab].toLowerCase()} orders yet.`}
        </p>
      ) : (
        <div className="anim-stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4">
          {shown.map((o) => {
            const product = products.find((p) => p.id === o.productId);
            const lateBy = -daysToGo(o, today);
            const closedDay = o.closedAt?.slice(0, 10);
            const took = o.placedAt && closedDay ? daysBetween(o.placedAt.slice(0, 10), closedDay) : null;
            const onTime = closedDay ? closedDay <= o.due : null;
            return (
              <section key={`${o.po}-${o.productId}-${o.closedAt ?? ""}`} aria-label={`PO #${o.po}, ${o.item}`} className="bg-card border border-line rounded-[18px] p-5 flex flex-col gap-4">
                <div className="box-head mb-0! flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-lg font-bold">
                      PO #{o.po} <span className="font-normal text-muted">· {o.item}</span>
                    </h2>
                    <p className="text-[13px] text-muted">
                      {o.qty} {o.unit} · {money(o.total)} · from {o.supplier}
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

                {o.outcome !== "cancelled" && <Steps order={o} />}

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

                <History order={o} />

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
          })}
        </div>
      )}

      {shipping && <ShipDelivery order={shipping} onDone={done} onClose={() => setShipping(null)} />}
      {redating && <ChangeDue order={redating} onDone={done} onClose={() => setRedating(null)} />}
      {receiving && <ReceiveOrder productId={receiving} onDone={done} onClose={() => setReceiving(null)} />}
    </main>
  );
}
