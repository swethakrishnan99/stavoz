import { useState, type ChangeEvent, type FormEvent } from "react";
import Modal from "./Modal";
import Button from "./Button";
import StatusChip from "./StatusChip";
import { StepButton } from "./MovementControls";
import { money } from "../lib/sampleData";
import { COVER_DAYS, orderAmount, speed } from "../lib/forecast";
import { useInventory } from "../state/inventoryContext";
import { addDays, shortDate, todayISO } from "../lib/dates";
import { leadDays } from "../lib/purchaseOrder";
import { packCount, packOf, plural } from "../lib/packs";
import type { PurchaseOrder, ReorderItem } from "../types";
import { usePlan } from "../state/planContext";

const inputClass =
  "h-11 w-full px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink";


interface ReorderDialogProps {
  item: ReorderItem;
  poNumber: number;
  onOrder: (order: PurchaseOrder) => void;
  onClose: () => void;
}

export default function ReorderDialog({ item, poNumber, onOrder, onClose }: ReorderDialogProps) {
  const { suppliers, forecasts: allForecasts } = useInventory();
  const { pro } = usePlan();
  const forecasts = pro ? allForecasts : {};
  const suggested = orderAmount(item, forecasts);
  const forecast = forecasts[item.id];
  // A product added without a supplier starts on the first one in the list
  const startSupplier = item.supplier || suppliers[0]?.name || "";
  const [supplier, setSupplier] = useState(startSupplier);
  // A product sold in cases is ordered in cases by default; stock and the order's quantity stay in single units
  const pack = packOf(item);
  const [byPack, setByPack] = useState(!!pack);
  const [count, setCount] = useState(pack ? Math.max(1, Math.ceil(suggested / pack.size)) : suggested);
  const qty = pack && byPack ? count * pack.size : count;
  const suggestedCount = pack && byPack ? Math.max(1, Math.ceil(suggested / pack.size)) : suggested;
  function switchTo(packs: boolean) {
    if (!pack || packs === byPack) return;
    setCount(packs ? Math.max(1, Math.ceil(qty / pack.size)) : qty);
    setByPack(packs);
  }
  const [due, setDue] = useState(addDays(todayISO(), leadDays(suppliers, startSupplier)));
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const after = item.left + qty;
  const total = Math.round(qty * item.unitCost * 100) / 100;

  function changeSupplier(e: ChangeEvent<HTMLInputElement>) {
    setSupplier(e.target.value);
    setError("");
    if (suppliers.some((s) => s.name === e.target.value)) setDue(addDays(todayISO(), leadDays(suppliers, e.target.value))); // follow the supplier's lead time
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (qty < 1) return;
    if (!supplier.trim()) return setError("Enter who you're ordering from.");
    onOrder({ po: poNumber, productId: item.id, item: item.name, supplier: supplier.trim(), qty, unit: item.unit, due, total, note: note.trim(), ...(pack && byPack && { pack }) });
  }

  return (
    <Modal title={`Reorder ${item.name}`} subtitle={`Purchase order #${poNumber}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-table-head border border-line-soft text-sm">
            <StatusChip status={item.status} label={{ out: "Out of stock", low: "Low", ok: "In stock" }[item.status]} />
            <span>
              <strong>{item.left}</strong> {item.unit} on hand · reorder at <strong>{item.reorder}</strong> · {item.loc}
            </span>
          </div>

          <label className="flex flex-col gap-2 text-sm font-semibold">
            Supplier
            <input type="text" list="supplier-options" value={supplier} onChange={changeSupplier} placeholder="Who are you ordering from?" className={inputClass} />
            <datalist id="supplier-options">
              {suppliers.map((s) => (
                <option key={s.name} value={s.name}>
                  usually {s.leadDays} {s.leadDays === 1 ? "day" : "days"}
                </option>
              ))}
            </datalist>
            {error && <span role="alert" className="font-normal text-danger">{error}</span>}
          </label>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-sm font-semibold">Quantity</div>
              {pack && (
                <div role="group" aria-label="Order in" className="inline-flex rounded-[10px] border border-input p-0.5 text-sm">
                  {[true, false].map((packs) => (
                    <button
                      key={String(packs)}
                      type="button"
                      aria-pressed={byPack === packs}
                      onClick={() => switchTo(packs)}
                      className={`min-h-9 px-3 rounded-lg font-semibold cursor-pointer ${byPack === packs ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
                    >
                      {packs ? `${plural(pack.name, 2)} of ${pack.size}` : item.unit}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StepButton dir="down" onClick={() => setCount(Math.max(1, count - 1))} />
              <div className="min-w-16 text-center font-display text-[28px] font-bold" aria-live="polite">
                {count}
              </div>
              <StepButton dir="up" onClick={() => setCount(count + 1)} />
              <span className="text-sm text-muted">{pack && byPack ? `${plural(pack.name, count)} · ${qty} ${item.unit}` : item.unit}</span>
              {count !== suggestedCount && (
                <button
                  type="button"
                  onClick={() => setCount(suggestedCount)}
                  className="min-h-11 text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer"
                >
                  Use suggested ({pack && byPack ? packCount(suggestedCount, pack) : suggestedCount})
                </button>
              )}
            </div>
            {forecast && (
              <p className="mt-2 text-[13px] text-muted">
                Suggested from recent use: {speed(forecast.perDay, item.unit)}, enough for the {forecast.lead}-day wait and {COVER_DAYS} days after it arrives.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-2 text-sm font-semibold">
              Expected delivery
              <input
                type="date"
                value={due}
                min={addDays(todayISO(), 1)}
                onChange={(e) => e.target.value && setDue(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-semibold">
              Note (optional)
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Deliver to back door"
                className={inputClass}
              />
            </label>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 p-4 rounded-xl border border-line text-sm">
            <dt className="text-muted">Estimated cost</dt>
            <dd className="text-right font-semibold">
              {money(total)} <span className="font-normal text-muted">({money(item.unitCost)} each)</span>
            </dd>
            <dt className="text-muted">Arrives</dt>
            <dd className="text-right font-semibold">{shortDate(due)}</dd>
            <dt className="text-muted">On hand after delivery</dt>
            <dd className={`text-right font-semibold ${after > item.reorder ? "text-success" : "text-warning"}`}>
              {after} {item.unit}
              {after <= item.reorder && " · still at or below reorder point"}
            </dd>
          </dl>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" className="px-[18px]">
            Place order
          </Button>
        </div>
      </form>
    </Modal>
  );
}
