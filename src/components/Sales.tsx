import { Fragment, useState } from "react";
import { AlertTriangle, Ban, Printer, Banknote, Check, CircleDollarSign, CircleCheck, ExternalLink, FileText, MapPin, Package, PackageCheck, Plus, Route, RotateCcw, RotateCw, Store, Truck, Undo2 } from "lucide-react";
import { History, Steps } from "./Timeline";
import Button from "./Button";
import PageHeader from "./PageHeader";
import StatCard from "./StatCard";
import { NewSale, ReturnSale, ShipSale } from "./SaleDialogs";
import ReturnCard, { type RefundActions } from "./ReturnCard";
import ReturnLabel, { type SentLabel } from "./ReturnLabel";
import RecordChat from "./RecordChat";
import { money } from "../lib/sampleData";
import { clockTime, dayLabel, todayISO } from "../lib/dates";
import { STATUS_LABELS, isDelivered, isOpen, orderTotal, returnPreset, returnable, saleSteps, toCheck, saleTimeline, saleTrackingUrl, shortItems } from "../lib/sales";
import { downloadPackingSlip, downloadPackingSlips } from "../lib/packingSlip";
import { inRange, matches, rangeDays, useView, type DateRange } from "../lib/listView";
import { PAGE_SIZES, pageOf } from "../lib/paging";
import ListTools, { StepDots } from "./ListTools";
import TablePager from "./TablePager";
import { pickOrder } from "../lib/pickOrder";
import { shopifyAnswerReturn, shopifyFulfil, shopifyRefundQuote, shopifyRefundReturn } from "../lib/shopifyApi";
import { voidLabel } from "../lib/shippingApi";
import { printLabel } from "../lib/labelPrint";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import type { SaleReturn, SalesOrder, SalesStatus, ShopifyStep } from "../types";

type Tab = "all" | SalesStatus | "delivered";
const TABS: Tab[] = ["all", "toPack", "packed", "shipped", "delivered", "cancelled"];
const TAB_LABELS: Record<Tab, string> = { ...STATUS_LABELS, all: "All", shipped: "On the way", delivered: "Delivered" };
const EMPTY: Record<Tab, string> = {
  all: "No orders yet. New orders show up here.",
  toPack: "Nothing to pack. New orders show up here.",
  packed: "Nothing packed and waiting to ship.",
  shipped: "Nothing on the way to customers.",
  delivered: "No deliveries yet.",
  cancelled: "No cancelled orders.",
};
/** Which tab an order is in: shipped orders move to Delivered when they arrive */
const tabOf = (o: SalesOrder): Tab => (isDelivered(o) ? "delivered" : o.status);
/** An order from Shopify: Stavoz tells Shopify when it's packed for pickup, picked up, shipped or paid */
/** Where the order goes, for an opened list row: the address it ships to, or where it's picked up */
const where = (o: SalesOrder) =>
  o.shipping?.kind === "pickup" ? (o.shipping.place ? `Picked up at ${o.shipping.place}` : "") : o.address ? `Ships to ${o.address}` : "";

/** Taken off the items by discount codes or automatic discounts */
const discountOf = (o: SalesOrder) => o.lines.reduce((n, l) => n + (l.listPrice && l.listPrice > l.price ? (l.listPrice - l.price) * l.qty : 0), 0);
const fromShopify = (o: SalesOrder) => o.channel === "Shopify" && !!o.externalId;
const shopifyPickup = (o: SalesOrder) => fromShopify(o) && o.shipping?.kind === "pickup";
const SHOPIFY_SAYS: Record<ShopifyStep, string> = {
  ready: "Shopify marked it ready for pickup and let the customer know.",
  pickedUp: "It's fulfilled in Shopify too.",
  shipped: "It's fulfilled in Shopify too, and Shopify emailed the customer.",
  delivered: "It's marked delivered in Shopify too.",
  paid: "It's marked paid in Shopify too.",
};
/** How each update reads in the order's history */
const STEP_SENT: Record<ShopifyStep, string> = { ready: "ready for pickup", pickedUp: "picked up", shipped: "shipped", delivered: "delivered", paid: "paid" };
type Shipped = { carrier: string; tracking: string; url?: string; notify?: boolean; testLabel?: boolean };
const chip = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-white text-[13px] font-semibold text-ink";

/** Customer orders: pack them, ship them, and take returns */
export default function Sales({ initialQuery = "" }: { initialQuery?: string }) {
  const { sales, products, business, reserved, locationNames, packSale, unpackSale, shipSale, cancelSale, markDelivered, markPaid, noteShopify, markLabelVoided, answerReturn, keepReturnOut, markReturnRefunded, cloud, mode } = useInventory();
  const [voiding, setVoiding] = useState<string | null>(null);
  const [labelBusy, setLabelBusy] = useState("");
  const auth = useAuth();
  const [problem, setProblem] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState(initialQuery);
  const [range, setRange] = useState<DateRange>("any");
  const [custom, setCustom] = useState<{ from?: string; to?: string }>({});
  const [view, setView] = useView("orders");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[1]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // Opened from an alert (?q=#1011): that order, opened up
  const [opened, setOpened] = useState<string | null>(() => (initialQuery && sales.find((o) => o.number === initialQuery)?.id) || null);
  const [adding, setAdding] = useState(false);
  const [shipping, setShipping] = useState<SalesOrder | null>(null);
  const [returning, setReturning] = useState<{ order: SalesOrder; ret?: SaleReturn } | null>(null);
  const [approving, setApproving] = useState<{ order: SalesOrder; ret: SaleReturn } | null>(null);
  const [answering, setAnswering] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const today = todayISO();
  // Search and dates narrow every tab; the counts on the tabs follow them
  const days = rangeDays(range, today, custom);
  const filtering = !!query.trim() || range !== "any";
  const found = sales.filter((o) => inRange(o.at, days) && matches(query, o.number, o.customer, o.channel, o.tracking, o.carrier, o.email, o.phone, o.address, ...o.lines.map((l) => l.name)));
  const count = (t: Tab) => (t === "all" ? found.length : found.filter((o) => tabOf(o) === t).length);
  const rows = tab === "all" ? found : found.filter((o) => tabOf(o) === tab);
  const { current: shownPage, rows: paged } = pageOf(rows, page, pageSize);
  const tickedOrders = sales.filter((o) => ticked.has(o.id));
  const toPackTicked = tickedOrders.filter((o) => o.status === "toPack");
  const slipsTicked = tickedOrders.filter((o) => o.status !== "cancelled");
  const allOnPage = paged.length > 0 && paged.every((o) => ticked.has(o.id));
  const tick = (id: string, on: boolean) =>
    setTicked((t) => {
      const next = new Set(t);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  /** Filters changed: back to the first page */
  const refilter = <T,>(set: (v: T) => void) => (v: T) => (set(v), setPage(1));
  const shippedToday = sales.filter((o) => o.status === "shipped" && o.shippedAt?.startsWith(today)).length;
  const openValue = sales.filter(isOpen).reduce((n, o) => n + orderTotal(o), 0);
  const held = [...reserved.values()].filter((q) => q > 0).length;

  /** Done in Stavoz: Shopify follows (packed for pickup and shipped also email the customer) */
  /**
   * Tells Shopify what just happened, and records how it went on the order (its history, and a Try again
   * when it didn't work). Nothing is skipped without saying why.
   */
  async function tellShopify(o: SalesOrder, step: ShopifyStep, message: string, shipped?: Shipped) {
    setNotice(message);
    setProblem("");
    if (!fromShopify(o) || (step === "ready" && !shopifyPickup(o)) || (step === "delivered" && o.shipping?.kind === "pickup")) return;
    if (mode !== "own") return; // the demo's orders aren't in a real store
    const sent = `${STEP_SENT[step]}${shipped?.carrier ? ` · ${shipped.carrier}` : ""}${shipped?.tracking ? ` · ${shipped.tracking}` : ""}`;
    const fail = (why: string) => {
      noteShopify(o.id, { step, ok: false, what: `Shopify not updated (${sent}): ${why}`, error: why });
      setProblem(`Order ${o.number}: Shopify wasn't updated. ${why}`);
    };
    if (!cloud.businessId) return fail("This business isn't saved to your account yet, so Stavoz can't reach Shopify.");
    const token = await auth.accessToken().catch(() => null);
    if (!token) return fail("You're signed out. Sign in, then use Try again.");
    try {
      const r = await shopifyFulfil(cloud.businessId, o.externalId!, step, token, shipped, o.number);
      if (r.withoutTracking) {
        // A free test label on a real order: fulfilled all the same, but its made-up tracking isn't sent
        noteShopify(o.id, { step, ok: true, what: `Sent to Shopify: ${STEP_SENT[step]}. Fulfilled, without the test label's tracking (not a test order).` });
        setNotice(`${message} It's fulfilled in Shopify. The test label's tracking wasn't sent and the customer wasn't emailed: a test label can't really be posted, so buy a real one to ship it.`);
      } else if (r.already) {
        noteShopify(o.id, { step, ok: true, what: `Sent to Shopify: ${sent}. It already had it.` });
      } else {
        noteShopify(o.id, { step, ok: true, what: `Sent to Shopify: ${sent}. ${r.fulfilledFirst ? "Fulfilled first, then updated." : "Updated."}` });
        setNotice(`${message} ${SHOPIFY_SAYS[step]}`);
      }
    } catch (e) {
      const text = (e as Error).message;
      fail(/failed to fetch|network|load failed/i.test(text) ? "No internet connection. Use Try again when you're back online." : text);
    }
  }

  /** For Delivered: the tracking to fulfil with, if Shopify never heard the order shipped */
  const deliveredInfo = (o: SalesOrder): Shipped => ({ carrier: o.carrier ?? "", tracking: o.tracking ?? "", ...(o.trackingUrl && { url: o.trackingUrl }), notify: false, ...(o.label?.test && { testLabel: true }) });

  /** Sends the last update again, with what the order says now (its carrier and tracking) */
  function retryShopify(o: SalesOrder) {
    const step = o.shopify!.step;
    const shipped: Shipped | undefined =
      step === "shipped" || step === "delivered"
        ? { carrier: o.carrier ?? "", tracking: o.tracking ?? "", ...(o.trackingUrl && { url: o.trackingUrl }), ...(o.label?.test && { testLabel: true }) }
        : undefined;
    void tellShopify(o, step, `Order ${o.number}: trying Shopify again.`, shipped);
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

  /** Approves a return (from its dialog, maybe with a return label): in Shopify first, then on the order. Throws, for the dialog to show. */
  async function approveReturn(o: SalesOrder, ret: SaleReturn, sent?: SentLabel) {
    let labelProblem = "";
    if (mode === "own" && fromShopify(o)) {
      try {
        const token = await auth.accessToken().catch(() => null);
        if (!token || !cloud.businessId) throw new Error("Sign in again to continue.");
        const r = await shopifyAnswerReturn(cloud.businessId, ret.id, "approve", token, "", o.number, sent && { url: sent.label.url, tracking: sent.label.tracking, ...(sent.label.trackingUrl && { trackingUrl: sent.label.trackingUrl }) });
        labelProblem = r.labelProblem ?? "";
      } catch (e) {
        const text = (e as Error).message;
        throw new Error(/failed to fetch|network|load failed/i.test(text) ? "No internet connection. Try again when you're back online." : `The return wasn't approved. ${text}`, { cause: e });
      }
    }
    answerReturn(o.id, ret.id, "approved", "", sent);
    setApproving(null);
    setNotice(
      sent
        ? labelProblem
          ? `Order ${o.number}: return approved, but Shopify didn't take the label (${labelProblem}). Print it from the return and send it to the customer.`
          : `Order ${o.number}: return approved. Shopify emailed the customer the ${sent.label.carrier} label. ${sent.paidBy === "customer" ? `${money(sent.label.cost)} comes off their refund.` : "You pay the label."}`
        : `Order ${o.number}: return approved. Shopify emailed the customer. When the items arrive, check them here.`
    );
  }

  /** Approves or declines a return request: in Shopify first (it emails the customer), then on the order */
  async function answer(o: SalesOrder, ret: SaleReturn, status: "approved" | "declined", note = "") {
    setProblem("");
    const done = () => {
      answerReturn(o.id, ret.id, status, note);
      setNotice(
        status === "approved"
          ? `Order ${o.number}: return approved. Shopify emailed the customer. When the items arrive, check them here.`
          : `Order ${o.number}: return declined. Shopify emailed the customer.`
      );
    };
    if (mode !== "own" || !fromShopify(o)) return done(); // the demo's orders aren't in a real store
    setAnswering(ret.id);
    try {
      const token = await auth.accessToken().catch(() => null);
      if (!token || !cloud.businessId) throw new Error("Sign in again to continue.");
      await shopifyAnswerReturn(cloud.businessId, ret.id, status === "approved" ? "approve" : "decline", token, note, o.number);
      done();
    } catch (e) {
      const text = (e as Error).message;
      setProblem(`Order ${o.number}: the return wasn't ${status === "approved" ? "approved" : "declined"}. ${/failed to fetch|network|load failed/i.test(text) ? "No internet connection. Try again when you're back online." : text}`);
    } finally {
      setAnswering("");
    }
  }

  /** Refunding a store's return from here: Shopify works out the amount, sends it back and closes the return. The demo's orders aren't in a real store, so there it's worked out from the order. */
  function refundActions(o: SalesOrder, ret: SaleReturn): RefundActions | undefined {
    const real = mode === "own";
    if (o.channel !== "Shopify" || (real && !fromShopify(o))) return undefined;
    const token = async () => {
      const t = await auth.accessToken().catch(() => null);
      if (!t || !cloud.businessId) throw new Error("Sign in again to continue.");
      return t;
    };
    const offline = (e: unknown) => {
      const text = (e as Error).message;
      return new Error(/failed to fetch|network|load failed/i.test(text) ? "No internet connection. Try again when you're back online." : text);
    };
    const demoQuote = () => {
      const items = ret.lines.reduce((n, l) => n + (o.lines.find((x) => (l.uid ? x.uid === l.uid : x.productId === l.productId))?.price ?? 0) * l.qty, 0);
      return { items: Math.round(items * 100) / 100, shipping: o.shipping?.charged ?? 0, currency: "CAD" };
    };
    return {
      quote: async () => {
        if (!real) return demoQuote();
        try {
          const { items, shipping, currency } = await shopifyRefundQuote(cloud.businessId!, ret.id, await token());
          return { items, shipping, currency };
        } catch (e) {
          throw offline(e);
        }
      },
      refund: async (shipping, deduct) => {
        let amount = real ? 0 : Math.max(0, Math.round((demoQuote().items + (shipping ? demoQuote().shipping : 0) - deduct) * 100) / 100);
        if (real) {
          try {
            const r = await shopifyRefundReturn(cloud.businessId!, ret.id, shipping, await token(), o.number, deduct);
            amount = r.amount;
          } catch (e) {
            throw offline(e);
          }
        }
        markReturnRefunded(o.id, ret.id, amount, money(amount));
        setNotice(amount > 0 ? `Order ${o.number}: refunded ${money(amount)}. Shopify closed the return and emailed the customer.` : `Order ${o.number}: return closed in Shopify.`);
      },
      later: () => {
        markReturnRefunded(o.id, ret.id, null);
        setNotice(`Order ${o.number}: refund it in Shopify (Orders, then the order, then Process and refund).`);
      },
    };
  }

  /** The full order card: items, steps, history and every action (Cards view, and a List row opened up) */
  function card(o: SalesOrder, framed = true) {
    const short = isOpen(o) ? shortItems(o, sales, products) : [];
    const back = o.lines.reduce((n, l) => n + (l.returned ?? 0), 0);
    // To pack: each item shows where it's kept, in walking order (tank by tank, shelf by shelf)
    const packing = o.status === "toPack";
    const picks = packing ? pickOrder(o.lines, products, locationNames) : o.lines.map((line, index) => ({ line, index, location: undefined }));
    const sorted = packing && new Set(picks.flatMap((p) => (p.location ? [p.location] : []))).size > 1; // worth saying when there's more than one place
    return (
      <section key={o.id} aria-label={`Order ${o.number}`} className={`flex flex-col gap-4 ${framed ? "bg-card border border-line rounded-[18px] p-5" : ""}`}>
        {framed ? (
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
        ) : (
          // Opened from a list row: the row above already says which order it is, so only what it doesn't show
          (where(o) || o.shipping || o.payment) && (
            <div className="flex flex-col gap-2">
              {where(o) && <p className="text-[13px] text-muted">{where(o)}</p>}
              {(o.shipping || o.payment) && (
                <p className="xl:hidden flex flex-wrap gap-2">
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
          )
        )}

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
                  {l.refunded ? <span className="text-muted"> · {l.refunded} refunded</span> : null}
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
              <span className="text-muted whitespace-nowrap text-right">
                {l.listPrice && l.listPrice > l.price ? (
                  <>
                    <s className="block text-[12px]">
                      <span className="sr-only">Before the discount: </span>
                      {money(l.qty * l.listPrice)}
                    </s>
                    {money(l.qty * l.price)}
                  </>
                ) : (
                  money(l.qty * l.price)
                )}
              </span>
            </li>
          ))}
          {discountOf(o) > 0 && (
            <li className="flex justify-between gap-3 py-2 text-muted">
              <span>Discount</span>
              <span>−{money(discountOf(o))}</span>
            </li>
          )}
          <li className="flex justify-between gap-3 pt-2 font-semibold">
            <span>Total</span>
            <span>{money(orderTotal(o))}</span>
          </li>
          {!!o.payment?.refunded && (
            <li className="flex justify-between gap-3 pt-1.5 text-danger font-semibold">
              <span>Refunded in {o.channel}</span>
              <span>−{money(o.payment.refunded)}</span>
            </li>
          )}
          {o.customerPaid !== undefined && Math.abs(o.customerPaid - orderTotal(o)) >= 0.01 && (
            <li className="pt-1.5 text-[13px] text-muted">
              The customer paid {money(o.customerPaid)} in {o.channel}, with shipping and tax.
            </li>
          )}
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
        {(o.returns ?? [])
          .filter((r) => r.status !== "cancelled")
          .map((r) => (
            <ReturnCard
              key={r.id}
              order={o}
              ret={r}
              busy={answering === r.id}
              onApprove={() => setApproving({ order: o, ret: r })}
              onDecline={(note) => void answer(o, r, "declined", note)}
              onPutBack={() => setReturning({ order: o, ret: r })}
              onKeepOut={() => (keepReturnOut(o.id, r.id), setNotice(`Order ${o.number}: the returned items stay out of stock.`))}
              refund={refundActions(o, r)}
            />
          ))}
        {o.shopify && !o.shopify.ok && (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 rounded-xl bg-warning-100 text-warning text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-[200px]">
              <span className="font-semibold">Shopify not updated ({STEP_SENT[o.shopify.step]}).</span> {o.shopify.error}
            </span>
            <Button className="text-sm px-3.5 min-h-10" onClick={() => retryShopify(o)}>
              <RotateCw className="w-4 h-4" /> Try again
            </Button>
          </div>
        )}
        <History events={saleTimeline(o)} />
        <RecordChat conv={`order:${o.id}`} title={`Order ${o.number.startsWith("#") ? o.number : `#${o.number}`} · ${o.customer}`} what="order" />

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
              <Button variant="primary" className="text-sm px-3.5" onClick={() => (markDelivered(o.id), tellShopify(o, "delivered", `Order ${o.number} is marked delivered.`, deliveredInfo(o)))}>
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
              <Button className="text-sm px-3.5" onClick={() => setReturning({ order: o })}>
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
  }

  /** Mark several orders packed at once (Shopify pickups are set Ready for pickup too) */
  function packTicked(list: SalesOrder[]) {
    const message = list.length === 1 ? `Order ${list[0].number} is packed.` : `${list.length} orders are packed.`;
    list.forEach((o) => packSale(o.id));
    setTicked(new Set());
    setNotice(message);
    setProblem("");
    list.filter(shopifyPickup).forEach((o) => void tellShopify(o, "ready", message));
  }

  /** The one button a list row shows: the order's next step */
  function nextStep(o: SalesOrder) {
    const small = "text-sm px-3 min-h-10 whitespace-nowrap";
    if (o.status === "toPack")
      return (
        <Button variant="primary" className={small} onClick={() => (packSale(o.id), tellShopify(o, "ready", `Order ${o.number} is packed.`))}>
          Mark packed
        </Button>
      );
    if (o.status === "packed")
      return o.shipping?.kind === "pickup" ? (
        <Button variant="primary" className={small} onClick={() => (shipSale(o.id, { pickedUp: true }), tellShopify(o, "pickedUp", `Order ${o.number} is picked up.`))}>
          Picked up
        </Button>
      ) : (
        <Button variant="primary" className={small} onClick={() => setShipping(o)}>
          Ship
        </Button>
      );
    if (o.status === "shipped" && !o.deliveredAt)
      return (
        <Button className={small} onClick={() => (markDelivered(o.id), tellShopify(o, "delivered", `Order ${o.number} is marked delivered.`, deliveredInfo(o)))}>
          Mark delivered
        </Button>
      );
    return null;
  }

  /** One line per order; click it to open the full card underneath */
  function orderRow(o: SalesOrder) {
    const open = opened === o.id;
    const toggle = () => setOpened(open ? null : o.id);
    const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
    return (
      <Fragment key={o.id}>
        <tr onClick={toggle} className={`border-t border-line-soft cursor-pointer align-middle ${open ? "bg-table-head/60" : "hover:bg-table-head/40"}`}>
          <td className="pl-4 py-3" onClick={stop}>
            <input
              type="checkbox"
              aria-label={`Tick order ${o.number}`}
              checked={ticked.has(o.id)}
              onChange={(e) => tick(o.id, e.target.checked)}
              className="w-[18px] h-[18px] accent-navy cursor-pointer align-middle"
            />
          </td>
          <td className="px-3 py-3 whitespace-nowrap">
            <button type="button" aria-expanded={open} onClick={(e) => (stop(e), toggle())} className="font-bold text-left cursor-pointer hover:underline">
              Order {o.number}
            </button>
            <span className="block text-[13px] text-muted">
              {dayLabel(o.at.slice(0, 10))}
              <span className="hidden lg:inline">, {clockTime(o.at)}</span>
            </span>
          </td>
          <td className="px-3 py-3">
            <span className="flex flex-wrap items-center gap-2">
              {o.customer}
              <span className="hidden lg:inline text-[12px] font-semibold px-2 py-0.5 rounded-full bg-white text-navy-700 border border-line whitespace-nowrap">{o.channel}</span>
              {o.returns?.some((r) => r.status === "requested") ? (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full bg-warning-100 text-warning whitespace-nowrap">
                  <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> Return requested
                </span>
              ) : (
                o.returns?.some(toCheck) && (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full bg-[#E6F1FB] text-[#0C447C] whitespace-nowrap">
                    <Undo2 className="w-3.5 h-3.5" aria-hidden="true" /> Return to check
                  </span>
                )
              )}
              {o.shopify && !o.shopify.ok && (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full bg-warning-100 text-warning whitespace-nowrap">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Shopify not updated
                </span>
              )}
            </span>
          </td>
          <td className="hidden xl:table-cell px-3 py-3">
            <span className="flex gap-1.5 whitespace-nowrap">
              {o.shipping && (
                <span className={chip}>
                  {o.shipping.name}
                </span>
              )}
              {o.payment && (o.payment.method || o.payment.paid) && (
                <span className={chip}>
                  {o.payment.paid && <CircleCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />}
                  {o.payment.paid ? (o.payment.method ? `Paid · ${o.payment.method}` : "Paid") : o.payment.method}
                  {!o.payment.paid && <span className="font-normal text-warning">· not paid</span>}
                </span>
              )}
            </span>
          </td>
          <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">{money(orderTotal(o))}</td>
          <td className="hidden lg:table-cell px-3 py-3">{o.status === "cancelled" ? <span className="text-[13px] font-semibold text-muted">Cancelled</span> : <StepDots steps={saleSteps(o)} />}</td>
          <td className="px-3 py-2 pr-4 text-right" onClick={stop}>
            {/* Opened: the card underneath has this button, so it isn't shown twice */}
            {!open && nextStep(o)}
          </td>
        </tr>
        {open && (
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
            onClick={() => (setTab(s), setPage(1))}
            className={`h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors ${
              tab === s ? "bg-navy border-navy text-white" : "bg-cream border-line text-ink hover:bg-line-soft"
            }`}
          >
            {TAB_LABELS[s]} <span className={tab === s ? "text-white/70" : "text-muted"}>{count(s)}</span>
          </button>
        ))}
      </div>

      <ListTools
        query={query}
        onQuery={refilter(setQuery)}
        placeholder="Search orders, customers, tracking"
        range={range}
        onRange={refilter(setRange)}
        custom={custom}
        onCustom={refilter(setCustom)}
        view={view}
        onView={setView}
      />

      {view === "list" && ticked.size > 0 && (
        <div role="region" aria-label="Ticked orders" className="flex flex-wrap items-center gap-2 px-4 py-2.5 rounded-xl border border-line bg-table-head">
          <span className="text-sm font-semibold flex-1 min-w-[120px]">{ticked.size} ticked</span>
          {slipsTicked.length > 0 && (
            <Button className="text-sm px-3.5" onClick={() => downloadPackingSlips(slipsTicked, business, products)}>
              <FileText className="w-4 h-4" /> Print {slipsTicked.length === 1 ? "packing slip" : `${slipsTicked.length} packing slips`}
            </Button>
          )}
          {toPackTicked.length > 0 && (
            <Button variant="primary" className="text-sm px-3.5" onClick={() => packTicked(toPackTicked)}>
              <PackageCheck className="w-4 h-4" /> Mark {toPackTicked.length} packed
            </Button>
          )}
          <button type="button" onClick={() => setTicked(new Set())} className="min-h-11 px-2 text-sm font-semibold text-danger hover:underline cursor-pointer">
            Clear
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="bg-card border border-line rounded-[18px] p-8 text-center text-muted">{filtering ? "No orders match your search or dates." : EMPTY[tab]}</p>
      ) : (
        <div className={view === "list" ? "bg-card border border-line rounded-[18px] overflow-hidden" : "flex flex-col gap-4"}>
          {view === "list" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-table-head text-left text-[13px] text-muted">
                    <th scope="col" className="w-11 pl-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Tick every order on this page"
                        checked={allOnPage}
                        onChange={(e) => paged.forEach((o) => tick(o.id, e.target.checked))}
                        className="w-[18px] h-[18px] accent-navy cursor-pointer align-middle"
                      />
                    </th>
                    <th scope="col" className="px-3 py-3 font-semibold">Order</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Customer</th>
                    <th scope="col" className="hidden xl:table-cell px-3 py-3 font-semibold">Delivery · payment</th>
                    <th scope="col" className="px-3 py-3 font-semibold text-right">Total</th>
                    <th scope="col" className="hidden lg:table-cell px-3 py-3 font-semibold">Progress</th>
                    <th scope="col" className="px-3 py-3"><span className="sr-only">Next step</span></th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((o) => orderRow(o))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="anim-stagger grid grid-cols-[repeat(auto-fill,minmax(min(100%,380px),1fr))] gap-4">{paged.map((o) => card(o))}</div>
          )}
          {rows.length > PAGE_SIZES[0] && (
            <div className={view === "list" ? "" : "bg-card border border-line rounded-[18px] overflow-hidden"}>
              <TablePager
                total={rows.length}
                page={shownPage}
                pageSize={pageSize}
                onPage={(n) => (setPage(n), setOpened(null))}
                onPageSize={(n) => (setPageSize(n), setPage(1))}
                note={filtering || tab !== "all" ? ` (${sales.length} orders in total)` : ""}
              />
            </div>
          )}
        </div>
      )}

      {adding && <NewSale onDone={done} onClose={() => setAdding(false)} />}
      {shipping && <ShipSale order={shipping} onDone={done} onClose={() => setShipping(null)} onShipped={(s) => tellShopify(shipping, "shipped", `Order ${shipping.number} shipped.`, s)} />}
      {returning && (
        <ReturnSale
          order={returning.order}
          {...(returning.ret && { preset: returnPreset(returning.order, returning.ret), returnId: returning.ret.id })}
          onDone={done}
          onClose={() => setReturning(null)}
        />
      )}
      {approving && <ReturnLabel order={approving.order} ret={approving.ret} onApprove={(sent) => approveReturn(approving.order, approving.ret, sent)} onClose={() => setApproving(null)} />}
    </main>
  );
}
