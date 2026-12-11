import { useState } from "react";
import { Link } from "react-router";
import { Check, CircleCheck, Loader2, Printer, RefreshCw } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import AddressFields from "./AddressFields";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { addressGaps, arrival, buyLabel, guessAddress, labelRates, rateTags, shippingDifference, STARTER_BOXES, type Rate } from "../lib/shippingApi";
import { printLabel } from "../lib/labelPrint";
import { stockForLines } from "../lib/sales";
import { money } from "../lib/sampleData";
import { nowStamp } from "../lib/dates";
import type { Address, SalesOrder, ShippingLabel } from "../types";

const input = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink";
const CUSTOM = "Custom size";

/**
 * Ship an order with a label bought here: check the address, pick the box, compare the carriers' rates,
 * buy one, then print it. Buying ships the order (its stock comes out), and Shopify follows.
 */
export default function BuyLabel({
  order,
  onDone,
  onClose,
  onManual,
  onShipped,
}: {
  order: SalesOrder;
  onDone: (message: string) => void;
  onClose: () => void;
  onManual: () => void;
  onShipped?: (shipped: { carrier: string; tracking: string; url?: string; notify: boolean; testLabel?: boolean }) => void;
}) {
  const { business, setBusiness, products, shipSale, cloud } = useInventory();
  const auth = useAuth();
  const boxes = business.boxes ?? STARTER_BOXES;
  const [to, setTo] = useState<Address>(() => ({
    ...(order.shipTo ?? guessAddress(order.address ?? "", order.customer)),
    ...(order.phone && !order.shipTo?.phone && { phone: order.phone }),
    ...(order.email && { email: order.email }),
  }));
  const [editing, setEditing] = useState(() => addressGaps(order.shipTo ?? guessAddress(order.address ?? "", order.customer)).length > 0);
  const [boxName, setBoxName] = useState(boxes[0]?.name ?? CUSTOM);
  const box = boxes.find((b) => b.name === boxName);
  const [size, setSize] = useState(() => ({ length: box?.length ?? 0, width: box?.width ?? 0, height: box?.height ?? 0 }));
  const [weight, setWeight] = useState(() => (box?.weight ? String(box.weight) : ""));
  const [rates, setRates] = useState<{ shipment: string; list: Rate[]; mode: "test" | "live" } | null>(null);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState<"" | "rates" | "buy" | "print">("");
  const [error, setError] = useState("");
  const [notify, setNotify] = useState(true);
  const [bought, setBought] = useState<ShippingLabel | null>(null);
  const fromShopify = order.channel === "Shopify" && !!order.externalId;
  const fromGaps = addressGaps(business.shipFrom);
  const toGaps = addressGaps(to);
  const kg = Number(weight);
  const leaving = stockForLines(order.lines, products);
  const charged = order.shipping?.charged ?? 0;

  const changed = () => (setRates(null), setPicked(""), setError(""));
  function pickBox(name: string) {
    setBoxName(name);
    const b = boxes.find((x) => x.name === name);
    if (b) {
      setSize({ length: b.length, width: b.width, height: b.height });
      if (b.weight) setWeight(String(b.weight));
    }
    changed();
  }

  async function withToken<T>(what: "rates" | "buy", fn: (businessId: string, token: string) => Promise<T>): Promise<T | undefined> {
    setBusy(what);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token || !cloud.businessId) throw new Error("Sign in again to continue.");
      return await fn(cloud.businessId, token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function getRates() {
    const r = await withToken("rates", (b, t) => labelRates(b, { from: business.shipFrom!, to, parcel: { ...size, weight: kg }, reference: order.number }, t));
    if (r) {
      setRates({ shipment: r.shipment, list: r.rates, mode: r.mode });
      setPicked(r.rates[0]?.id ?? "");
    }
  }

  async function buy() {
    if (!rates || !picked) return;
    const r = await withToken("buy", (b, t) => buyLabel(b, rates.shipment, picked, t));
    if (!r) return;
    const label: ShippingLabel = { ...r.label, at: nowStamp(), ...(r.mode === "test" && { test: true }) };
    shipSale(order.id, { carrier: label.carrier, tracking: label.tracking, label });
    // Remember this box's weight for next time
    if (box) setBusiness({ ...business, boxes: boxes.map((b) => (b.name === box.name ? { ...b, weight: kg } : b)) });
    // A test label only reaches Shopify if the Shopify order is a test too (the server checks)
    onShipped?.({ carrier: label.carrier, tracking: label.tracking, ...(label.trackingUrl && { url: label.trackingUrl }), notify, ...(label.test && { testLabel: true }) });
    setBought(label);
  }

  async function print(withSlip: boolean) {
    if (!bought) return;
    setBusy("print");
    setError("");
    try {
      await printLabel(bought, business, withSlip ? { order, products } : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The label couldn't be opened. Try again.");
    } finally {
      setBusy("");
    }
  }

  const tags = rates ? rateTags(rates.list) : {};
  const chosen = rates?.list.find((r) => r.id === picked);
  const finish = () => onDone(`Order ${order.number} shipped with ${bought!.carrier}. ${leaving.length === 1 ? "1 product" : `${leaving.length} products`} came out of stock.`);

  if (bought)
    return (
      <Modal title={`Order ${order.number} is shipped`} subtitle={`${bought.carrier} · ${bought.service}`} onClose={finish} maxWidth="sm:max-w-md">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-4 text-[15px]">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="w-12 h-12 rounded-full bg-success-100 text-success grid place-items-center">
              <Check className="w-6 h-6" strokeWidth={2.6} aria-hidden="true" />
            </span>
            <p className="font-semibold">Label ready to print</p>
            <p className="font-mono text-[15px] px-3 py-1 rounded-lg bg-table-head">{bought.tracking}</p>
            {bought.test && <p className="text-sm font-semibold text-warning">Test label from your EasyPost test key: it's free and can't be shipped. Its tracking goes to Shopify only for test orders and development stores.</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" disabled={busy === "print"} onClick={() => print(false)}>
              <Printer className="w-4 h-4" /> Print label
            </Button>
            <Button disabled={busy === "print"} onClick={() => print(true)}>
              Label + packing slip
            </Button>
          </div>
          <ul className="rounded-xl border border-line p-3.5 flex flex-col gap-2 text-sm">
            <li className="flex gap-2">
              <CircleCheck className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <b>Stock</b> · {leaving.length === 1 ? "1 product" : `${leaving.length} products`} came out as Sold
              </span>
            </li>
            {fromShopify && (
              <li className="flex gap-2">
                <CircleCheck className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <b>Shopify</b> · {bought.test && !order.test ? "not told: a test label never goes to a real order" : `order Fulfilled with the tracking${notify ? ", and the customer is emailed the link" : ""}`}
                </span>
              </li>
            )}
            {!bought.test && (
              <li className="flex gap-2">
                <CircleCheck className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <b>QuickBooks</b> · if it's connected, {money(bought.cost)} goes in as a shipping cost with the next update
                </span>
              </li>
            )}
          </ul>
          <p className="text-[13px] text-muted">Didn't use it? Void the label from the order before it's scanned, and EasyPost refunds it.</p>
          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end px-5 py-4 border-t border-line-soft">
          <Button variant="primary" onClick={finish}>
            Done
          </Button>
        </div>
      </Modal>
    );

  return (
    <Modal
      title={`Ship order ${order.number}`}
      subtitle={[order.customer, order.shipping?.name && `${order.shipping.name}${order.shipping.charged ? ` (customer paid ${money(order.shipping.charged)})` : ""}`].filter(Boolean).join(" · ")}
      onClose={onClose}
      maxWidth="sm:max-w-lg"
    >
      <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
        {fromGaps.length > 0 && (
          <p className="rounded-xl bg-warning-100 border border-warning-border px-4 py-3 text-sm font-semibold text-warning">
            Your ship-from address needs a {fromGaps.join(", ")}.{" "}
            <Link to="/settings/apps?open=shipping" className="underline underline-offset-2">
              Add it in Settings → Connected apps → Shipping labels
            </Link>
            .
          </p>
        )}

        <section aria-labelledby="ship-to-h" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 id="ship-to-h" className="text-sm font-semibold">
              Ship to
            </h3>
            {!editing && (
              <button type="button" onClick={() => setEditing(true)} className="text-sm font-semibold text-navy-700 hover:underline cursor-pointer">
                Edit
              </button>
            )}
          </div>
          {editing ? (
            <AddressFields value={to} onChange={(a) => (setTo(a), changed())} idPrefix="ship-to" company />
          ) : (
            <p className="rounded-xl bg-table-head px-3.5 py-2.5 leading-relaxed">
              {to.name}
              {to.company && <span className="block">{to.company}</span>}
              <span className="block">{[to.street1, to.street2].filter(Boolean).join(", ")}</span>
              <span className="block">
                {to.city} {to.state} {to.zip}
                {to.phone && ` · ${to.phone}`}
              </span>
            </p>
          )}
          {editing && toGaps.length > 0 && <p className="text-[13px] font-semibold text-warning">Needs a {toGaps.join(", ")}.</p>}
        </section>

        <section aria-labelledby="package-h" className="flex flex-col gap-2">
          <h3 id="package-h" className="text-sm font-semibold">
            Package
          </h3>
          <div className="flex flex-wrap gap-2">
            <label className="flex-1 min-w-[200px]">
              <span className="sr-only">Box</span>
              <select value={boxName} onChange={(e) => pickBox(e.target.value)} className={`${input} w-full`}>
                {boxes.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} · {b.length} × {b.width} × {b.height} cm
                  </option>
                ))}
                <option value={CUSTOM}>{CUSTOM}</option>
              </select>
            </label>
            <label className="flex items-center gap-2 w-[130px]">
              <span className="sr-only">Weight in kilograms</span>
              <input type="number" min="0" step="0.01" inputMode="decimal" value={weight} onChange={(e) => (setWeight(e.target.value), changed())} placeholder="Weight" className={`${input} w-full`} />
              <span className="text-sm text-muted">kg</span>
            </label>
          </div>
          {boxName === CUSTOM && (
            <div className="flex gap-2">
              {(["length", "width", "height"] as const).map((k) => (
                <label key={k} className="flex flex-col gap-1 text-[13px] font-semibold flex-1">
                  {k === "length" ? "Length (cm)" : k === "width" ? "Width (cm)" : "Height (cm)"}
                  <input type="number" min="0" step="0.1" value={size[k] || ""} onChange={(e) => (setSize({ ...size, [k]: Number(e.target.value) }), changed())} className={input} />
                </label>
              ))}
            </div>
          )}
          <p className="text-[13px] text-muted">Weigh the packed box. Stavoz remembers the last weight for each box.</p>
        </section>

        {!rates ? (
          <Button onClick={getRates} disabled={busy === "rates" || fromGaps.length > 0 || toGaps.length > 0 || !(kg > 0) || !(size.length > 0 && size.width > 0 && size.height > 0)}>
            {busy === "rates" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {busy === "rates" ? "Asking the carriers…" : "Get rates"}
          </Button>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold mb-2">Pick a rate</legend>
            {rates.list.map((r) => (
              <label key={r.id} className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 cursor-pointer ${picked === r.id ? "border-navy border-2 bg-cream" : "border-line"}`}>
                <input type="radio" name="rate" value={r.id} checked={picked === r.id} onChange={() => setPicked(r.id)} className="accent-navy w-4 h-4" />
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">
                    {r.carrier} · {r.service}
                    {tags[r.id] && <span className={`ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full ${tags[r.id] === "Cheapest" ? "bg-success-100 text-success" : "bg-[#E6F1FB] text-[#0C447C]"}`}>{tags[r.id]}</span>}
                  </span>
                  {arrival(r) && <span className="block text-[13px] text-muted">{arrival(r)}</span>}
                </span>
                <span className="text-right">
                  <span className="block font-bold">{money(r.price)}</span>
                  {charged > 0 && <span className={`block text-[12px] font-semibold ${r.price <= charged ? "text-success" : "text-warning"}`}>{shippingDifference(charged, r.price)}</span>}
                </span>
              </label>
            ))}
            {rates.mode === "test" && <p className="text-[13px] font-semibold text-warning">Test key: these are sample rates, and the label will be a free sample.</p>}
          </fieldset>
        )}

        {fromShopify && (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="accent-navy w-4 h-4 mt-0.5" />
            <span>
              Email the customer their tracking link <span className="text-muted">(Shopify sends it)</span>
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-t border-line-soft">
        <button type="button" onClick={onManual} className="text-sm font-semibold text-navy-700 hover:underline cursor-pointer">
          I already have a label
        </button>
        <span className="flex-1" />
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!chosen || busy === "buy"} onClick={buy}>
          {busy === "buy" ? "Buying…" : chosen ? `Buy label · ${money(chosen.price)}` : "Buy label"}
        </Button>
      </div>
    </Modal>
  );
}
