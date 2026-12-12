import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import BuyLabel from "./BuyLabel";
import { useAuth } from "../state/authContext";
import { shippingStatus } from "../lib/shippingApi";
import { money } from "../lib/sampleData";
import { CARRIERS } from "../lib/deliveries";
import { availableQty, nextOrderNumber, orderTotal, returnable, stockForLines } from "../lib/sales";
import { nowStamp } from "../lib/dates";
import { useInventory } from "../state/inventoryContext";
import type { SalesOrder } from "../types";

const input = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";
const field = "flex flex-col gap-2 text-sm font-semibold";
const optional = <span className="font-normal text-muted">(optional)</span>;

function Footer({ onClose, submit, disabled }: { onClose: () => void; submit: string; disabled?: boolean }) {
  return (
    <div className="flex justify-end gap-3 px-5 py-4 border-t border-line-soft">
      <Button onClick={onClose}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={disabled}>
        {submit}
      </Button>
    </div>
  );
}

interface Line {
  key: number;
  productId: string;
  qty: number;
  price: string;
}

/** An order taken by phone, email or in person. Its stock is held until it ships. */
export function NewSale({ onDone, onClose }: { onDone: (message: string) => void; onClose: () => void }) {
  const { products, sales, reserved, addSale } = useInventory();
  const sorted = [...products].sort((a, b) => a.name.localeCompare(b.name));
  const priceOf = (id: string) => String(products.find((p) => p.id === id)?.price ?? "");
  const [customer, setCustomer] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 0, productId: "", qty: 1, price: "" }]);
  const [tried, setTried] = useState(false);

  const filled = lines.filter((l) => l.productId && l.qty > 0);
  const total = filled.reduce((n, l) => n + l.qty * (Number(l.price) || 0), 0);
  const change = (key: number, changes: Partial<Line>) => setLines((list) => list.map((l) => (l.key === key ? { ...l, ...changes } : l)));

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTried(true);
    if (!customer.trim() || !filled.length) return;
    const number = nextOrderNumber(sales);
    addSale({
      number,
      channel: "Manual",
      customer: customer.trim(),
      address: address.trim() || undefined,
      note: note.trim() || undefined,
      at: nowStamp(),
      lines: filled.map((l) => ({ productId: l.productId, name: products.find((p) => p.id === l.productId)!.name, qty: l.qty, price: Number(l.price) || 0 })),
    });
    onDone(`Order ${number} for ${customer.trim()} is ready to pack.`);
  }

  return (
    <Modal title="New order" subtitle="Its stock is held for it until you ship" onClose={onClose} maxWidth="sm:max-w-2xl">
      <form onSubmit={save} className="flex flex-col min-h-0" noValidate>
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={field}>
              <label htmlFor="sale-customer">Customer</label>
              <input
                id="sale-customer"
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                placeholder="Name or business"
                className={input}
                aria-invalid={tried && !customer.trim()}
                aria-describedby={tried && !customer.trim() ? "sale-customer-error" : undefined}
              />
              {tried && !customer.trim() && (
                <span id="sale-customer-error" className="text-[13px] font-normal text-danger">
                  Who is the order for?
                </span>
              )}
            </div>
            <label className={field}>
              <span>Ship to {optional}</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Leave empty for pickup" className={input} />
            </label>
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-semibold mb-2">Items</legend>
            {lines.map((l, i) => {
              const p = products.find((x) => x.id === l.productId);
              const free = p ? availableQty(p.qty, reserved.get(p.id) ?? 0) : 0;
              return (
                <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_76px_92px_40px] gap-2 items-start">
                  <label className="flex flex-col gap-1">
                    <span className="sr-only">Product {i + 1}</span>
                    <select value={l.productId} onChange={(e) => change(l.key, { productId: e.target.value, price: priceOf(e.target.value) })} className={input}>
                      <option value="">Choose a product</option>
                      {sorted.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    {p && !p.bundle && (
                      <span className={`text-[13px] ${l.qty > free ? "text-warning font-semibold" : "text-muted"}`}>
                        {free} {p.unit} available{l.qty > free ? ", so this will wait for stock" : ""}
                      </span>
                    )}
                    {p?.bundle && <span className={`text-[13px] ${l.qty > p.qty ? "text-warning font-semibold" : "text-muted"}`}>{p.qty} can be made up now</span>}
                  </label>
                  <label>
                    <span className="sr-only">Quantity {i + 1}</span>
                    <input type="number" min={1} step="any" inputMode="decimal" value={l.qty} onChange={(e) => change(l.key, { qty: Number(e.target.value) })} className={`${input} w-full`} />
                  </label>
                  <label>
                    <span className="sr-only">Price each {i + 1}</span>
                    <input type="number" min={0} step="0.01" inputMode="decimal" value={l.price} onChange={(e) => change(l.key, { price: e.target.value })} placeholder="Price" className={`${input} w-full`} />
                  </label>
                  <button
                    type="button"
                    onClick={() => setLines((list) => (list.length > 1 ? list.filter((x) => x.key !== l.key) : list))}
                    aria-label={`Remove item ${i + 1}`}
                    disabled={lines.length === 1}
                    className="w-10 h-11 grid place-items-center rounded-lg text-muted hover:bg-cream hover:text-danger cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
            {tried && !filled.length && <span className="text-[13px] text-danger font-semibold">Add at least one item.</span>}
            <button
              type="button"
              onClick={() => setLines((list) => [...list, { key: Math.max(...list.map((x) => x.key)) + 1, productId: "", qty: 1, price: "" }])}
              className="self-start min-h-11 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add another item
            </button>
          </fieldset>

          <label className={field}>
            <span>Note {optional}</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Gift wrap, deliver after 3 pm" className={input} />
          </label>

          <p className="text-sm text-muted">
            Total <strong className="text-ink">{money(total)}</strong>
          </p>
        </div>
        <Footer onClose={onClose} submit="Add order" />
      </form>
    </Modal>
  );
}

type Shipped = { carrier: string; tracking: string; url?: string; notify?: boolean; testLabel?: boolean };

/** Shipping takes the order's items out of stock as "Sold": with a label bought here (EasyPost connected), or one from elsewhere */
export function ShipSale({ order, onDone, onClose, onShipped }: { order: SalesOrder; onDone: (message: string) => void; onClose: () => void; onShipped?: (shipped: Shipped) => void }) {
  const { cloud } = useInventory();
  const auth = useAuth();
  const [labels, setLabels] = useState<"checking" | "on" | "off">(cloud.businessId ? "checking" : "off");
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (!cloud.businessId) return;
    let live = true;
    auth
      .accessToken()
      .then((t) => (t ? shippingStatus(cloud.businessId!, t) : { connected: false }))
      .then((s) => live && setLabels(s.connected ? "on" : "off"))
      .catch(() => live && setLabels("off"));
    return () => {
      live = false;
    };
  }, [cloud.businessId, auth]);

  if (labels === "checking")
    return (
      <Modal title={`Ship order ${order.number}`} subtitle={order.customer} onClose={onClose} maxWidth="sm:max-w-md">
        <p className="px-5 py-6 text-sm text-muted">Checking…</p>
      </Modal>
    );
  if (labels === "on" && !manual) return <BuyLabel order={order} onDone={onDone} onClose={onClose} onManual={() => setManual(true)} onShipped={onShipped} />;
  return <ShipByHand order={order} onDone={onDone} onClose={onClose} onShipped={onShipped} labelsOff={labels === "off" && !!cloud.businessId} />;
}

/** Shipped with a label from elsewhere (or our own delivery): the carrier and tracking number are typed in */
function ShipByHand({ order, onDone, onClose, onShipped, labelsOff }: { order: SalesOrder; onDone: (message: string) => void; onClose: () => void; onShipped?: (shipped: Shipped) => void; labelsOff: boolean }) {
  const { products, shipSale } = useInventory();
  const [carrier, setCarrier] = useState(CARRIERS[0].name);
  const [tracking, setTracking] = useState("");
  const own = carrier === "Supplier's own delivery";
  const leaving = stockForLines(order.lines, products);

  function ship(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const shipped = { carrier: own ? "Our own delivery" : carrier, tracking: own ? "" : tracking.trim() };
    shipSale(order.id, shipped);
    onShipped?.(shipped);
    onDone(`Order ${order.number} shipped. ${leaving.length === 1 ? "1 product" : `${leaving.length} products`} came out of stock.`);
  }

  return (
    <Modal title={`Ship order ${order.number}`} subtitle={order.customer} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={ship} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <label className={field}>
            Sent with
            <select value={carrier} onChange={(e) => setCarrier(e.target.value)} className={input}>
              {CARRIERS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name === "Supplier's own delivery" ? "We deliver it ourselves" : c.name}
                </option>
              ))}
            </select>
          </label>
          {!own && (
            <label className={field}>
              <span>Tracking number {optional}</span>
              <input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="e.g. 7023 4410 8892" className={input} autoComplete="off" />
            </label>
          )}
          {labelsOff && <p className="text-[13px] text-muted">Want to compare carriers and print the label here? Connect EasyPost in Settings → Connected apps → Shipping labels.</p>}
          <div>
            <p className="text-sm font-semibold mb-2">Comes out of stock as Sold</p>
            <ul className="rounded-xl bg-table-head text-sm divide-y divide-line-soft">
              {leaving.map((s) => (
                <li key={s.product.id} className="flex justify-between gap-3 px-3.5 py-2.5">
                  <span>{s.product.name}</span>
                  <span className="font-semibold whitespace-nowrap">
                    −{s.qty} {s.product.unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <Footer onClose={onClose} submit="Mark shipped" />
      </form>
    </Modal>
  );
}

/** Items that came back go on hand again as "Customer return" */
export function ReturnSale({ order, preset, returnId, onDone, onClose }: { order: SalesOrder; preset?: Record<string, number>; returnId?: string; onDone: (message: string) => void; onClose: () => void }) {
  const { returnSale } = useInventory();
  const lines = returnable(order);
  const [back, setBack] = useState<Record<string, number>>(preset ?? {});
  const [note, setNote] = useState("");
  const count = Object.values(back).reduce((n, q) => n + q, 0);
  const refund = orderTotal({ lines: lines.map((l) => ({ ...l, qty: back[l.productId] ?? 0 })) });

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    returnSale(
      order.id,
      Object.entries(back).map(([productId, qty]) => ({ productId, qty })),
      note,
      returnId
    );
    onDone(`${count} ${count === 1 ? "item" : "items"} from order ${order.number} went back in stock.`);
  }

  return (
    <Modal title={`Return from order ${order.number}`} subtitle={returnId ? "Only what can be sold again. Change the numbers if some of it is damaged." : order.customer} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <div className="flex flex-col gap-3">
            {lines.map((l) => (
              <label key={l.productId} className="grid grid-cols-[minmax(0,1fr)_88px] gap-3 items-center text-sm">
                <span>
                  <span className="font-semibold">{l.name}</span>
                  <span className="block text-[13px] text-muted">
                    {l.left} of {l.qty} can come back
                  </span>
                </span>
                <input
                  type="number"
                  min={0}
                  max={l.left}
                  step="any"
                  inputMode="decimal"
                  value={back[l.productId] ?? 0}
                  onChange={(e) => setBack((b) => ({ ...b, [l.productId]: Math.min(l.left, Math.max(0, Number(e.target.value) || 0)) }))}
                  aria-label={`How many ${l.name} came back`}
                  className={`${input} w-full`}
                />
              </label>
            ))}
          </div>
          <label className={field}>
            <span>Reason {optional}</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Wrong size, damaged in the post" className={input} />
          </label>
          {count > 0 && (
            <p className="text-sm text-muted">
              Refund at the price paid: <strong className="text-ink">{money(refund)}</strong>
            </p>
          )}
        </div>
        <Footer onClose={onClose} submit="Put back in stock" disabled={count === 0} />
      </form>
    </Modal>
  );
}
