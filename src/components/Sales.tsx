import { useState } from "react";
import { AlertTriangle, Ban, Printer, Banknote, Check, CircleDollarSign, CircleCheck, ExternalLink, FileText, MapPin, Package, PackageCheck, Plus, Route, RotateCcw, Store, Truck, Undo2 } from "lucide-react";
import { History, Steps } from "./Timeline";
import Button from "./Button";
import PageHeader from "./PageHeader";
import StatCard from "./StatCard";
import { NewSale, ReturnSale, ShipSale } from "./SaleDialogs";
import { money } from "../lib/sampleData";
import { clockTime, dayLabel, todayISO } from "../lib/dates";
import { STATUS_LABELS, isDelivered, isOpen, orderTotal, returnable, saleSteps, saleTimeline, saleTrackingUrl, shortItems } from "../lib/sales";
import { downloadPackingSlip } from "../lib/packingSlip";
import { pickOrder } from "../lib/pickOrder";
import { shopifyFulfil } from "../lib/shopifyApi";
import { voidLabel } from "../lib/shippingApi";
import { printLabel } from "../lib/labelPrint";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import type { SalesOrder, SalesStatus } from "../types";

type Tab = SalesStatus | "delivered";
const TABS: Tab[] = ["toPack", "packed", "shipped", "delivered", "cancelled"];
const TAB_LABELS: Record<Tab, string> = { ...STATUS_LABELS, shipped: "On the way", delivered: "Delivered" };
const EMPTY: Record<Tab, string> = {
  toPack: "Nothing to pack. New orders show up here.",
  packed: "Nothing packed and waiting to ship.",
  shipped: "Nothing on the way to customers.",
  delivered: "No deliveries yet.",
  cancelled: "No cancelled orders.",
};
/** Which tab an order is in: shipped orders move to Delivered when they arrive */
const tabOf = (o: SalesOrder): Tab => (isDelivered(o) ? "delivered" : o.status);
/** An order from Shopify: Stavoz tells Shopify when it's packed for pickup, picked up, shipped or paid */
const fromShopify = (o: SalesOrder) => o.channel === "Shopify" && !!o.externalId;
const shopifyPickup = (o: SalesOrder) => fromShopify(o) && o.shipping?.kind === "pickup";
const SHOPIFY_SAYS: Record<"ready" | "pickedUp" | "shipped" | "paid", string> = {
  ready: "Shopify marked it ready for pickup and let the customer know.",
  pickedUp: "It's fulfilled in Shopify too.",
  shipped: "It's fulfilled in Shopify too, and Shopify emailed the customer.",
  paid: "It's marked paid in Shopify too.",
};
const chip = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-white text-[13px] font-semibold text-ink";

/** Customer orders: pack them, ship them, and take returns */
export default function Sales() {
  const { sales, products, business, reserved, locationNames, packSale, unpackSale, shipSale, cancelSale, markDelivered, markPaid, markLabelVoided, cloud } = useInventory();
  const [voiding, setVoiding] = useState<string | null>(null);
  const [labelBusy, setLabelBusy] = useState("");
  const auth = useAuth();
  const [problem, setProblem] = useState("");
  const [tab, setTab] = useState<Tab>("toPack");
  const [adding, setAdding] = useState(false);
  const [shipping, setShipping] = useState<SalesOrder | null>(null);
  const [returning, setReturning] = useState<SalesOrder | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const count = (t: Tab) => sales.filter((o) => tabOf(o) === t).length;
  const rows = sales.filter((o) => tabOf(o) === tab);
  const today = todayISO();
  const shippedToday = sales.filter((o) => o.status === "shipped" && o.shippedAt?.startsWith(today)).length;
  const openValue = sales.filter(isOpen).reduce((n, o) => n + orderTotal(o), 0);
  const held = [...reserved.values()].filter((q) => q > 0).length;

  /** Done in Stavoz: Shopify follows (packed for pickup and shipped also email the customer) */
  async function tellShopify(o: SalesOrder, step: "ready" | "pickedUp" | "shipped" | "paid", message: string, shipped?: { carrier: string; tracking: string; url?: string; notify?: boolean; testLabel?: boolean }) {
    setNotice(message);
    setProblem("");
    if (!fromShopify(o) || (step === "ready" && !shopifyPickup(o)) || !cloud.businessId) return;
    try {
      const token = await auth.accessToken();
      if (!token) return;
      const r = await shopifyFulfil(cloud.businessId, o.externalId!, step, token, shipped);
      if (r.done) setNotice(`${message} ${SHOPIFY_SAYS[step]}`);
      else if (r.skipped) setNotice(`${message} Shopify wasn't told: a test label's tracking only goes to Shopify test orders.`);
    } catch (e) {
      setProblem(`Order ${o.number}: Shopify wasn't updated. ${(e as Error).message}`);
    }
  }

  /** Opens a bought label again, to print it */
  async function reprint(o: SalesOrder) {
    setLabelBusy(o.id);
    setProblem("");
    try {
      await printLabel(o.label!, business, { order: o, products });
    } catch (e) {
      setProblem(`Order ${o.number}: ${(e as Error).message}`);
    } finally {
      setLabelBusy("");
    }
  }

  /** Voids a bought label at EasyPost (before it's scanned, the money comes back) */
  async function voidIt(o: SalesOrder) {
    setLabelBusy(o.id);
    setProblem("");
    try {
      const token = await auth.accessToken();
      if (!token || !cloud.businessId) throw new Error("Sign in again to continue.");
      await voidLabel(cloud.businessId, o.label!.shipment, token);
      markLabelVoided(o.id);
      setNotice(`Order ${o.number}: label voided. EasyPost refunds it once the carrier confirms it wasn't used.`);
    } catch (e) {
      setProblem(`Order ${o.number}: the label wasn't voided. ${(e as Error).message}`);
    } finally {
      setLabelBusy("");
      setVoiding(null);
    }
  }

  const done = (message: string) => {
    setNotice(message);
    setAdding(false);
    setShipping(null);
    setReturning(null);
  };

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
      <PageHeader title="Orders" subtitle="Customer orders to pack and ship. Their stock is held until they ship.">
        <Button variant="primary" className="px-[18px]" onClick={() => setAdding(true)}>
          <Plus className="w-[18px] h-[18px]" />
          New order
        </Button>
      </PageHeader>

      {notice && (
        <p role="status" className="flex items-center gap-2 px-4 py-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          <Check className="w-4 h-4" strokeWidth={2.4} />
          {notice}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 px-4 py-3 rounded-xl bg-warning-100 text-warning text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          {problem}
        </p>
      )}

      <section aria-label="Summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <StatCard label="To pack" value={count("toPack")} note="waiting to be packed" />
        <StatCard label="Packed" value={count("packed")} note="ready to ship" />
        <StatCard label="Shipped today" value={shippedToday} note="out the door" />
        <StatCard label="Open orders" value={money(openValue)} note={`${held} ${held === 1 ? "product" : "products"} held`} />
      </section>

      <div role="tablist" aria-label="Order status" className="flex flex-wrap gap-2">
        {TABS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={tab === s}
            onClick={() => setTab(s)}
            className={`h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
              tab === s ? "bg-navy border-navy text-white" : "bg-cream border-line text-ink hover:bg-line-soft"
            }`}
          >
            {TAB_LABELS[s]} <span className={tab === s ? "text-white/70" : "text-muted"}>{count(s)}</span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="bg-card border border-line rounded-[18px] p-8 text-center text-muted">{EMPTY[tab]}</p>
      ) : (
        <div className="anim-stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4">
          {rows.map((o) => {
            const short = isOpen(o) ? shortItems(o, sales, products) : [];
            const back = o.lines.reduce((n, l) => n + (l.returned ?? 0), 0);
            // To pack: each item shows where it's kept, in walking order (tank by tank, shelf by shelf)
            const packing = o.status === "toPack";
            const picks = packing ? pickOrder(o.lines, products, locationNames) : o.lines.map((line, index) => ({ line, index, location: undefined }));
            const sorted = packing && new Set(picks.flatMap((p) => (p.location ? [p.location] : []))).size > 1; // worth saying when there's more than one place
            return (
              <section key={o.id} aria-label={`Order ${o.number}`} className="bg-card border border-line rounded-[18px] p-5 flex flex-col gap-4">
                <div className="box-head mb-0! flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-lg font-bold">
                      Order {o.number} <span className="font-normal text-muted">· {o.customer}</span>
                    </h2>
                    <p className="text-[13px] text-muted">
                      {dayLabel(o.at.slice(0, 10))}, {clockTime(o.at)}
                      {o.address && o.shipping?.kind !== "pickup" ? ` · ${o.address}` : o.shipping ? "" : " · Pickup"}
                    </p>
                    {(o.shipping || o.payment) && (
                      <p className="mt-2 flex flex-wrap gap-2">
                        {o.shipping && (
                          <span className={chip}>
                            {o.shipping.kind === "pickup" ? <Store className="w-4 h-4 text-muted" aria-hidden="true" /> : <Package className="w-4 h-4 text-muted" aria-hidden="true" />}
                            {o.shipping.name}
                            {o.shipping.place && <span className="font-normal text-muted">· {o.shipping.place}</span>}
                          </span>
                        )}
                        {o.payment && (o.payment.method || o.payment.paid) && (
                          <span className={chip}>
                            {o.payment.paid ? <CircleCheck className="w-4 h-4 text-success" aria-hidden="true" /> : <Banknote className="w-4 h-4 text-muted" aria-hidden="true" />}
                            {o.payment.paid ? (o.payment.method ? `Paid · ${o.payment.method}` : "Paid") : o.payment.method}
                            {!o.payment.paid && <span className="font-normal text-muted">· not paid yet</span>}
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                  <span className="text-[13px] font-semibold px-2.5 py-1 rounded-full bg-white text-navy-700 border border-line whitespace-nowrap">{o.channel}</span>
                </div>

                {sorted && (
                  <p className="-mb-2 flex items-center gap-1.5 text-[13px] text-muted">
                    <Route className="w-4 h-4" aria-hidden="true" />
                    Sorted by where to pick
                  </p>
                )}
                <ul className="text-sm divide-y divide-line-soft">
                  {picks.map(({ line: l, index: i, location }) => (
                    <li key={`${l.productId}-${i}`} className="flex justify-between items-center gap-3 py-2">
                      <span className="min-w-0">
                        <span>
                          <span className="font-semibold">{l.qty} ×</span> {l.name}
                          {!l.productId && <span className="text-warning font-semibold"> · not in Stavoz</span>}
                          {l.returned ? <span className="text-muted"> · {l.returned} returned</span> : null}
                        </span>
                        {location && (
                          <span className="mt-1.5 flex">
                            <span className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md border border-[#85B7EB] bg-[#E6F1FB] text-[#0C447C] text-xs font-semibold">
                              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                <span className="sr-only">Pick from </span>
                                {location}
                              </span>
                            </span>
                          </span>
                        )}
                      </span>
                      <span className="text-muted whitespace-nowrap">{money(l.qty * l.price)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-3 pt-2 font-semibold">
                    <span>Total</span>
                    <span>{money(orderTotal(o))}</span>
                  </li>
                </ul>

                {o.note && <p className="text-sm px-3 py-2 rounded-lg bg-table-head">{o.note}</p>}
                {short.length > 0 && (
                  <p className="text-[13px] font-semibold text-warning">Not enough on hand yet: {short.join(", ")}</p>
                )}
                {o.status !== "cancelled" && <Steps steps={saleSteps(o)} />}
                {o.status === "toPack" && shopifyPickup(o) && <p className="-mt-2 text-[13px] text-muted">Mark packed also sets it Ready for pickup in Shopify, and Shopify lets the customer know.</p>}
                {o.status === "shipped" && (o.carrier || o.tracking) && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <Truck className="w-4 h-4 text-muted" aria-hidden="true" />
                    <span>
                      {o.carrier ?? "Tracking"}
                      {o.tracking && <span className="text-muted"> · {o.tracking}</span>}
                    </span>
                    {saleTrackingUrl(o) && (
                      <a href={saleTrackingUrl(o)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
                        Track parcel <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="sr-only">(opens the carrier's page)</span>
                      </a>
                    )}
                  </p>
                )}
                {o.label && (
                  <p className="text-[13px] text-muted">
                    Label · {o.label.carrier} {o.label.service} · {money(o.label.cost)}
                    {o.shipping?.charged ? ` · customer paid ${money(o.shipping.charged)} for shipping` : ""}
                    {o.label.test && " · test"}
                    {o.label.voided && <span className="font-semibold text-warning"> · voided</span>}
                  </p>
                )}
                {voiding === o.id && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
                    <span className="text-sm font-semibold flex-1 min-w-[160px]">Void this label? Only if it wasn't used: the order stays shipped.</span>
                    <Button className="text-sm px-3.5" onClick={() => setVoiding(null)}>
                      Keep it
                    </Button>
                    <Button className="text-sm px-3.5 text-danger border-danger-border hover:bg-danger-100" disabled={labelBusy === o.id} onClick={() => voidIt(o)}>
                      Void label
                    </Button>
                  </div>
                )}
                {back > 0 && <p className="text-[13px] text-muted">{back} returned</p>}
                <History events={saleTimeline(o)} />

                {cancelling === o.id ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
                    <span className="text-sm font-semibold flex-1 min-w-[160px]">Cancel this order? Its stock is freed up.</span>
                    <Button className="text-sm px-3.5" onClick={() => setCancelling(null)}>
                      Keep it
                    </Button>
                    <Button
                      className="text-sm px-3.5 text-danger border-danger-border hover:bg-danger-100"
                      onClick={() => {
                        cancelSale(o.id);
                        setCancelling(null);
                        setNotice(`Cancelled order ${o.number}.`);
                      }}
                    >
                      Cancel order
                    </Button>
                  </div>
                ) : (
                  <div className="mt-auto flex flex-wrap items-center gap-2">
                    {o.status !== "cancelled" && (
                      <Button className="text-sm px-3.5" onClick={() => downloadPackingSlip(o, business, products)}>
                        <FileText className="w-4 h-4" /> Packing slip
                      </Button>
                    )}
                    {o.status === "toPack" && (
                      <Button variant="primary" className="text-sm px-3.5" onClick={() => (packSale(o.id), tellShopify(o, "ready", `Order ${o.number} is packed.`))}>
                        <PackageCheck className="w-4 h-4" /> Mark packed
                      </Button>
                    )}
                    {o.status === "packed" && (
                      <>
                        {o.shipping?.kind === "pickup" ? (
                          <Button variant="primary" className="text-sm px-3.5" onClick={() => (shipSale(o.id, { pickedUp: true }), tellShopify(o, "pickedUp", `Order ${o.number} is picked up.`))}>
                            <PackageCheck className="w-4 h-4" /> Picked up
                          </Button>
                        ) : (
                          <Button variant="primary" className="text-sm px-3.5" onClick={() => setShipping(o)}>
                            <Truck className="w-4 h-4" /> Ship
                          </Button>
                        )}
                        <Button className="text-sm px-3.5" onClick={() => unpackSale(o.id)}>
                          <Undo2 className="w-4 h-4" /> Not packed
                        </Button>
                      </>
                    )}
                    {o.payment && !o.payment.paid && o.status !== "cancelled" && (
                      <Button className="text-sm px-3.5" onClick={() => (markPaid(o.id), tellShopify(o, "paid", `Order ${o.number} is marked paid.`))}>
                        <CircleDollarSign className="w-4 h-4" /> Mark paid
                      </Button>
                    )}
                    {o.status === "shipped" && !o.deliveredAt && (
                      <Button variant="primary" className="text-sm px-3.5" onClick={() => (markDelivered(o.id), setNotice(`Order ${o.number} is marked delivered.`))}>
                        <PackageCheck className="w-4 h-4" /> Mark delivered
                      </Button>
                    )}
                    {o.label && !o.label.voided && (
                      <Button className="text-sm px-3.5" disabled={labelBusy === o.id} onClick={() => reprint(o)}>
                        <Printer className="w-4 h-4" /> Print label
                      </Button>
                    )}
                    {o.label && !o.label.voided && !o.deliveredAt && voiding !== o.id && (
                      <Button className="text-sm px-3.5" onClick={() => setVoiding(o.id)}>
                        <Ban className="w-4 h-4" /> Void label
                      </Button>
                    )}
                    {o.status === "shipped" && returnable(o).length > 0 && (
                      <Button className="text-sm px-3.5" onClick={() => setReturning(o)}>
                        <RotateCcw className="w-4 h-4" /> Return items
                      </Button>
                    )}
                    {isOpen(o) && (
                      <button type="button" onClick={() => setCancelling(o.id)} className="ml-auto min-h-11 px-1 text-sm font-semibold text-danger hover:underline cursor-pointer">
                        Cancel
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {adding && <NewSale onDone={done} onClose={() => setAdding(false)} />}
      {shipping && <ShipSale order={shipping} onDone={done} onClose={() => setShipping(null)} onShipped={(s) => tellShopify(shipping, "shipped", `Order ${shipping.number} shipped.`, s)} />}
      {returning && <ReturnSale order={returning} onDone={done} onClose={() => setReturning(null)} />}
    </main>
  );
}
