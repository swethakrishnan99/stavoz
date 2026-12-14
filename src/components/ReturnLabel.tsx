import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Check, Loader2, RefreshCw } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import AddressFields from "./AddressFields";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { addressGaps, arrival, buyLabel, guessAddress, labelRates, rateTags, shippingStatus, STARTER_BOXES, type Rate } from "../lib/shippingApi";
import { money } from "../lib/sampleData";
import { nowStamp } from "../lib/dates";
import type { Address, SaleReturn, SalesOrder, ShippingLabel } from "../types";

const input = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink";
const CUSTOM = "Custom size";

export type PaidBy = "customer" | "shop";
export interface SentLabel {
  label: ShippingLabel;
  paidBy: PaidBy;
}

/** The demo has no EasyPost account: sample rates and a sample label, so the steps can be tried */
const DEMO_RATES: Rate[] = [
  { id: "rate_demo_exp", carrier: "Canada Post", service: "Expedited Parcel", price: 12.4, currency: "CAD", days: 2 },
  { id: "rate_demo_reg", carrier: "Canada Post", service: "Regular Parcel", price: 9.85, currency: "CAD", days: 5 },
];

/**
 * Approving a return the customer asked for in the store: with a return label bought here (from the customer
 * back to the shop, emailed by Shopify with the return), or without one. The shop chooses who pays for the
 * label: the customer (it comes off their refund later) or the shop (full refund).
 */
export default function ReturnLabel({
  order,
  ret,
  onApprove,
  onClose,
}: {
  order: SalesOrder;
  ret: SaleReturn;
  onApprove: (sent?: SentLabel) => Promise<void>;
  onClose: () => void;
}) {
  const { business, cloud, mode } = useInventory();
  const auth = useAuth();
  const demo = mode !== "own";
  const [labels, setLabels] = useState<"checking" | "on" | "off">(demo ? "on" : cloud.businessId ? "checking" : "off");
  useEffect(() => {
    if (demo || !cloud.businessId) return;
    let live = true;
    auth
      .accessToken()
      .then((t) => (t ? shippingStatus(cloud.businessId!, t) : { connected: false }))
      .then((s) => live && setLabels(s.connected ? "on" : "off"))
      .catch(() => live && setLabels("off"));
    return () => {
      live = false;
    };
  }, [demo, cloud.businessId, auth]);

  const boxes = business.boxes ?? STARTER_BOXES;
  const [send, setSend] = useState(true);
  const [from, setFrom] = useState<Address>(() => ({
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
  const [paidBy, setPaidBy] = useState<PaidBy>("customer");
  const [busy, setBusy] = useState<"" | "rates" | "approve">("");
  const [error, setError] = useState("");
  const [bought, setBought] = useState<ShippingLabel | null>(null); // kept if approving fails, so it isn't bought twice

  const withLabel = send && labels === "on";
  const toGaps = addressGaps(from);
  const shopGaps = demo ? [] : addressGaps(business.shipFrom);
  const kg = Number(weight);
  const chosen = rates?.list.find((r) => r.id === picked);
  const tags = rates ? rateTags(rates.list) : {};
  const count = ret.lines.reduce((n, l) => n + l.qty, 0);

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

  async function token() {
    const t = await auth.accessToken();
    if (!t || !cloud.businessId) throw new Error("Sign in again to continue.");
    return t;
  }

  async function getRates() {
    setBusy("rates");
    setError("");
    try {
      if (demo) {
        setRates({ shipment: "shp_demo", list: DEMO_RATES, mode: "test" });
        setPicked(DEMO_RATES[0].id);
        return;
      }
      const r = await labelRates(cloud.businessId!, { from, to: business.shipFrom!, parcel: { ...size, weight: kg }, reference: ret.name ?? order.number, returning: true }, await token());
      setRates({ shipment: r.shipment, list: r.rates, mode: r.mode });
      setPicked(r.rates[0]?.id ?? "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function approve() {
    setBusy("approve");
    setError("");
    try {
      let label = bought;
      if (withLabel && !label) {
        if (!rates || !chosen) return;
        if (demo) label = { shipment: "shp_demo", carrier: chosen.carrier, service: chosen.service, tracking: "7023 9910 4471", cost: chosen.price, currency: chosen.currency, url: "", at: nowStamp(), test: true };
        else {
          const r = await buyLabel(cloud.businessId!, rates.shipment, chosen.id, await token());
          label = { ...r.label, at: nowStamp(), ...(r.mode === "test" && { test: true }) };
        }
        setBought(label);
      }
      await onApprove(withLabel && label ? { label, paidBy } : undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const ready = !withLabel || !!bought || !!chosen;
  const submit = withLabel ? (bought ? "Approve and send label" : chosen ? `Approve and send label · ${money(chosen.price)}` : "Approve and send label") : "Approve";

  return (
    <Modal title={`Approve return ${ret.name ?? ""}`.trim()} subtitle={`${order.customer} · ${count} ${count === 1 ? "item" : "items"} · order ${order.number}`} onClose={onClose} maxWidth="sm:max-w-lg">
      <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold mb-2">How does it come back?</legend>
          {(
            [
              [true, "Send a return label", labels === "off" ? "Connect EasyPost to buy return labels" : "Stavoz buys it; Shopify emails it to the customer"],
              [false, "No label", "The customer posts it themselves, or keeps it"],
            ] as const
          ).map(([v, title, hint]) => {
            const off = v && labels !== "on";
            return (
              <label key={title} className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 ${off ? "opacity-60" : "cursor-pointer"} ${send === v && !off ? "border-navy border-2 bg-cream" : "border-line"}`}>
                <input type="radio" name="how" checked={send === v && !off} disabled={off} onChange={() => (setSend(v), setError(""))} className="accent-navy w-4 h-4 mt-1" />
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-[13px] text-muted">{labels === "checking" && v ? "Checking…" : hint}</span>
                </span>
              </label>
            );
          })}
          {labels === "off" && (
            <Link to="/settings/apps?open=shipping" className="text-sm font-semibold text-navy-700 hover:underline">
              Set up shipping labels
            </Link>
          )}
        </fieldset>

        {withLabel && !bought && (
          <>
            {shopGaps.length > 0 && (
              <p className="rounded-xl bg-warning-100 border border-warning-border px-4 py-3 text-sm font-semibold text-warning">
                Your shop's address needs a {shopGaps.join(", ")}.{" "}
                <Link to="/settings/apps?open=shipping" className="underline underline-offset-2">
                  Add it in Settings → Connected apps → Shipping labels
                </Link>
                .
              </p>
            )}
            <section aria-labelledby="ret-from-h" className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 id="ret-from-h" className="text-sm font-semibold">
                  From the customer
                </h3>
                {!editing && (
                  <button type="button" onClick={() => setEditing(true)} className="text-sm font-semibold text-navy-700 hover:underline cursor-pointer">
                    Edit
                  </button>
                )}
              </div>
              {editing ? (
                <AddressFields value={from} onChange={(a) => (setFrom(a), changed())} idPrefix="ret-from" company />
              ) : (
                <p className="rounded-xl bg-table-head px-3.5 py-2.5 leading-relaxed">
                  {from.name}
                  <span className="block">{[from.street1, from.street2].filter(Boolean).join(", ")}</span>
                  <span className="block">
                    {from.city} {from.state} {from.zip}
                  </span>
                </p>
              )}
              {editing && toGaps.length > 0 && <p className="text-[13px] font-semibold text-warning">Needs a {toGaps.join(", ")}.</p>}
            </section>

            <section aria-labelledby="ret-pkg-h" className="flex flex-col gap-2">
              <h3 id="ret-pkg-h" className="text-sm font-semibold">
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
              <p className="text-[13px] text-muted">Guess what the customer will pack it in.</p>
            </section>

            {!rates ? (
              <Button onClick={getRates} disabled={busy === "rates" || shopGaps.length > 0 || toGaps.length > 0 || !(kg > 0) || !(size.length > 0 && size.width > 0 && size.height > 0)}>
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
                    <span className="font-bold">{money(r.price)}</span>
                  </label>
                ))}
                {rates.mode === "test" && <p className="text-[13px] font-semibold text-warning">{demo ? "Demo: sample rates, nothing is bought." : "Test key: these are sample rates, and the label will be a free sample."}</p>}
              </fieldset>
            )}
          </>
        )}

        {withLabel && (bought || chosen) && (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold mb-2">Who pays for the label?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["customer", "Customer", `Take ${money(bought?.cost ?? chosen?.price ?? 0)} off the refund`],
                  ["shop", "Shop", "Full refund"],
                ] as const
              ).map(([v, title, hint]) => (
                <label key={v} className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer ${paidBy === v ? "border-navy border-2 bg-cream" : "border-line"}`}>
                  <input type="radio" name="paid" checked={paidBy === v} onChange={() => setPaidBy(v)} className="accent-navy w-4 h-4 mt-1" />
                  <span>
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-[13px] text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[13px] text-muted">Your EasyPost account pays the carrier either way. Damaged or wrong items: the shop usually pays.</p>
          </fieldset>
        )}

        {bought && (
          <p className="flex items-center gap-2 text-sm font-semibold text-success">
            <Check className="w-4 h-4" aria-hidden="true" /> Label bought: {bought.carrier} · {bought.tracking}
          </p>
        )}
        <p className="text-[13px] text-muted">Shopify emails the customer{withLabel ? " the label and" : ""} how to send it back.</p>
        {error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-4 border-t border-line-soft">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!ready || busy !== "" || labels === "checking"} onClick={() => void approve()}>
          {busy === "approve" ? "Approving…" : submit}
        </Button>
      </div>
    </Modal>
  );
}
