import { useState, type FormEvent } from "react";
import Modal from "./Modal";
import Button from "./Button";
import { CARRIERS } from "../lib/deliveries";
import { shortDate } from "../lib/dates";
import { useInventory } from "../state/inventoryContext";
import type { PurchaseOrder } from "../types";

const input = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";
const field = "flex flex-col gap-2 text-sm font-semibold";
const optional = <span className="font-normal text-muted">(optional)</span>;

function Footer({ onClose, submit }: { onClose: () => void; submit: string }) {
  return (
    <div className="flex justify-end gap-3 px-5 py-4 border-t border-line-soft">
      <Button onClick={onClose}>Cancel</Button>
      <Button type="submit" variant="primary">
        {submit}
      </Button>
    </div>
  );
}

/** The supplier has sent it: carrier, tracking number, and the date they now give */
export function ShipDelivery({ order, onDone, onClose }: { order: PurchaseOrder; onDone: (message: string) => void; onClose: () => void }) {
  const { markShipped } = useInventory();
  const [carrier, setCarrier] = useState(order.carrier ?? CARRIERS[0].name);
  const [tracking, setTracking] = useState(order.tracking ?? "");
  const [due, setDue] = useState(order.due);
  const own = carrier === "Supplier's own delivery";

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    markShipped(order.productId, { carrier, tracking: own ? "" : tracking, due: due || undefined });
    onDone(`PO #${order.po} is on the way${due ? `, expected ${shortDate(due)}` : ""}.`);
  }

  return (
    <Modal title={order.shippedAt ? `Tracking for PO #${order.po}` : `PO #${order.po} has shipped`} subtitle={`${order.item} · from ${order.supplier}`} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <label className={field}>
            Sent with
            <select value={carrier} onChange={(e) => setCarrier(e.target.value)} className={input}>
              {CARRIERS.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          {!own && (
            <label className={field}>
              <span>Tracking number {optional}</span>
              <input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="From the supplier's email" className={input} autoComplete="off" />
            </label>
          )}
          <label className={field}>
            Expected to arrive
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} />
          </label>
        </div>
        <Footer onClose={onClose} submit={order.shippedAt ? "Save" : "Mark shipped"} />
      </form>
    </Modal>
  );
}

/** The supplier gave a new date */
export function ChangeDue({ order, onDone, onClose }: { order: PurchaseOrder; onDone: (message: string) => void; onClose: () => void }) {
  const { changeDue } = useInventory();
  const [due, setDue] = useState(order.due);
  const [why, setWhy] = useState("");

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!due) return;
    changeDue(order.productId, due, why);
    onDone(`PO #${order.po} is now expected ${shortDate(due)}.`);
  }

  return (
    <Modal title={`New date for PO #${order.po}`} subtitle={`${order.item} · from ${order.supplier}`} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={save} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <label className={field}>
            Expected to arrive
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} required />
          </label>
          <label className={field}>
            <span>Why {optional}</span>
            <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Supplier is out of stock until Monday" className={input} />
          </label>
        </div>
        <Footer onClose={onClose} submit="Save date" />
      </form>
    </Modal>
  );
}
