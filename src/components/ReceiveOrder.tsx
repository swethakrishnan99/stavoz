import { useState, type FormEvent } from "react";
import Modal from "./Modal";
import Button from "./Button";
import { StepButton } from "./MovementControls";
import { money } from "../lib/sampleData";
import { shortDate } from "../lib/dates";
import { useInventory } from "../state/inventoryContext";
import { stillToCome } from "../lib/deliveries";
import { inPacks, packOf, packsOf, plural, readPack } from "../lib/packs";
import type { Pack } from "../types";

/**
 * Mark a purchase order as delivered. The received amount defaults to what was ordered and can be
 * changed for a short or extra delivery. The order can also be cancelled from here.
 * A delivery can be counted in cases (or boxes, packs): it goes into stock as single units. If the
 * product doesn't have a pack size yet, it can be set here and is saved to the product.
 */
interface ReceiveOrderProps {
  productId: string;
  onDone: (message: string) => void;
  onClose: () => void;
}

export default function ReceiveOrder({ productId, onDone, onClose }: ReceiveOrderProps) {
  const { orders, products, receiveOrder, cancelOrder, updateProduct, can } = useInventory();
  const order = orders[productId];
  const product = products.find((p) => p.id === productId);
  const due = order ? stillToCome(order) : 0; // what's still to come (all of it, unless part already arrived)
  const known = packOf(order) ?? packOf(product);
  const [packSize, setPackSize] = useState(""); // setting a pack here, for a product without one
  const [packName, setPackName] = useState("");
  const [settingPack, setSettingPack] = useState(false);
  const typed = settingPack ? readPack(packSize, packName) : {};
  const pack: Pack | undefined = known ?? typed.pack;
  const startByPack = !!packOf(order) && due % packOf(order)!.size === 0;
  const [byPack, setByPack] = useState(startByPack);
  const [count, setCount] = useState(startByPack ? due / packOf(order)!.size : due);
  const counting = !!pack && byPack;
  const qty = counting ? count * pack.size : count;
  function switchTo(packs: boolean, p: Pack | undefined = pack) {
    if (!p || packs === byPack) return;
    setCount(packs ? Math.max(1, Math.round(qty / p.size)) : qty);
    setByPack(packs);
  }
  const [moreComing, setMoreComing] = useState(true);
  const [note, setNote] = useState("");
  const [bestBefore, setBestBefore] = useState("");
  const [batchCode, setBatchCode] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (!order || !product) return null;
  const after = product.qty + qty;

  const receive = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const keepOpen = qty < due && moreComing;
    if (!known && counting && can("editProducts")) updateProduct(productId, { pack }); // remembered for next time
    const packNote = counting ? packsOf(count, pack) : "";
    receiveOrder(productId, { qty, note: [packNote, note.trim()].filter(Boolean).join(" · "), batch: bestBefore ? { code: batchCode.trim(), bestBefore } : undefined, moreComing: keepOpen });
    onDone(`Received ${qty} ${product.unit}${packNote ? ` (${packNote})` : ""} of ${product.name} (PO #${order.po}). On hand is now ${after}.${keepOpen ? ` ${Math.round((due - qty) * 1000) / 1000} still to come.` : ""}`);
  };

  return (
    <Modal title={`Receive PO #${order.po}`} subtitle={`${product.name} · from ${order.supplier}`} onClose={onClose} maxWidth="sm:max-w-md">
      <form onSubmit={receive} className="flex flex-col min-h-0">
        <div className="overflow-y-auto px-5 py-5 flex flex-col gap-5 text-[15px]">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 p-3.5 rounded-xl bg-table-head text-sm">
            <dt className="text-muted">Ordered</dt>
            <dd className="text-right font-semibold">
              {order.qty} {order.unit}
              {inPacks(order.qty, pack) && <span className="font-normal text-muted"> ({inPacks(order.qty, pack)})</span>}
            </dd>
            {!!order.received && (
              <>
                <dt className="text-muted">Already arrived</dt>
                <dd className="text-right font-semibold">
                  {order.received} {order.unit}
                </dd>
              </>
            )}
            <dt className="text-muted">Due</dt>
            <dd className="text-right font-semibold">{shortDate(order.due)}</dd>
            <dt className="text-muted">Cost</dt>
            <dd className="text-right font-semibold">{money(order.total)}</dd>
          </dl>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-sm font-semibold">Quantity received</div>
              {pack && (
                <div role="group" aria-label="Count in" className="inline-flex rounded-[10px] border border-input p-0.5 text-sm">
                  {[true, false].map((packs) => (
                    <button
                      key={String(packs)}
                      type="button"
                      aria-pressed={byPack === packs}
                      onClick={() => switchTo(packs)}
                      className={`min-h-9 px-3 rounded-lg font-semibold cursor-pointer ${byPack === packs ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
                    >
                      {packs ? `${plural(pack.name, 2)} of ${pack.size}` : product.unit}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StepButton dir="down" onClick={() => setCount((n) => Math.max(0, n - 1))} />
              <div className="min-w-16 text-center font-display text-[28px] font-bold" aria-live="polite">
                {count}
              </div>
              <StepButton dir="up" onClick={() => setCount((n) => n + 1)} />
              <span className="text-sm text-muted">{counting ? `${plural(pack.name, count)} = ${qty} ${product.unit}` : product.unit}</span>
            </div>
            {!known && !settingPack && (
              <button type="button" onClick={() => setSettingPack(true)} className="mt-1 min-h-11 text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer">
                Arrived in cases or boxes?
              </button>
            )}
            {!known && settingPack && (
              <div className="mt-3 flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span>One</span>
                  <input
                    type="text"
                    value={packName}
                    onChange={(e) => setPackName(e.target.value)}
                    placeholder="case"
                    aria-label="What the pack is called"
                    className="h-11 w-28 px-3 rounded-[10px] border border-input text-[15px] text-ink placeholder:text-muted outline-none focus:border-ink"
                  />
                  <span>has</span>
                  <input
                    type="number"
                    min="2"
                    step="1"
                    inputMode="numeric"
                    value={packSize}
                    onChange={(e) => {
                      setPackSize(e.target.value);
                      const next = readPack(e.target.value, packName).pack;
                      if (next && !byPack) switchTo(true, next);
                      if (!next && byPack) {
                        setCount(qty);
                        setByPack(false);
                      }
                    }}
                    placeholder="24"
                    aria-label="How many in one pack"
                    className="h-11 w-24 px-3 rounded-[10px] border border-input text-[15px] text-ink placeholder:text-muted outline-none focus:border-ink"
                  />
                  <span>{product.unit}</span>
                </div>
                {typed.error ? (
                  <span role="alert" className="text-danger">{typed.error}</span>
                ) : (
                  can("editProducts") && <span className="text-muted">Saved to the product, so next time it's ready.</span>
                )}
              </div>
            )}
            {qty !== due && (
              <p className="mt-2 text-[13px] font-semibold text-warning">
                {qty < due ? `${Math.round((due - qty) * 1000) / 1000} short of the order.` : `${Math.round((qty - due) * 1000) / 1000} more than ordered.`}
              </p>
            )}
            {qty < due && (
              <fieldset className="mt-3 flex flex-col gap-2 text-sm">
                <legend className="sr-only">What about the rest?</legend>
                <label className="flex items-center gap-2.5 min-h-11 cursor-pointer">
                  <input type="radio" name="rest" checked={moreComing} onChange={() => setMoreComing(true)} className="w-4 h-4 accent-accent" />
                  The rest is still coming (keep the order open)
                </label>
                <label className="flex items-center gap-2.5 min-h-11 cursor-pointer">
                  <input type="radio" name="rest" checked={!moreComing} onChange={() => setMoreComing(false)} className="w-4 h-4 accent-accent" />
                  That's all (close the order)
                </label>
              </fieldset>
            )}
          </div>

          <label className="flex flex-col gap-2 text-sm font-semibold">
            <span>
              Note <span className="font-normal text-muted">(optional)</span>
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. 2 bags damaged, refund requested"
              className="h-11 px-3 rounded-[10px] border border-input text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-2 text-sm font-semibold">
              <span>
                Best before <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                type="date"
                value={bestBefore}
                onChange={(e) => setBestBefore(e.target.value)}
                className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink"
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-semibold">
              <span>
                Batch or lot <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                placeholder="From the label"
                className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
              />
            </label>
          </div>

          <p className="text-sm text-muted">
            On hand goes from {product.qty} to{" "}
            <strong className="text-ink">
              {after} {product.unit}
            </strong>
            .
          </p>

          <div className="border-t border-line-soft pt-4">
            {confirmCancel ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold flex-1 min-w-[160px]">Cancel this order? Nothing is added to stock.</span>
                <Button className="text-sm px-3.5" onClick={() => setConfirmCancel(false)}>
                  Keep it
                </Button>
                <Button
                  className="text-sm px-3.5 text-danger border-danger-border hover:bg-danger-100"
                  onClick={() => {
                    cancelOrder(productId);
                    onDone(`Cancelled PO #${order.po} for ${product.name}.`);
                  }}
                >
                  Cancel order
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="min-h-11 text-sm font-semibold text-danger hover:underline cursor-pointer"
              >
                Cancel this order instead
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          <Button onClick={onClose}>Close</Button>
          <Button type="submit" variant="primary" className="px-[18px]">
            Mark as received
          </Button>
        </div>
      </form>
    </Modal>
  );
}
