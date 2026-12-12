import RecordChat from "./RecordChat";
import { useState } from "react";
import { ChevronLeft, Trash2 } from "lucide-react";
import Button from "./Button";
import RecipeCard from "./RecipeCard";
import VariantsCard from "./VariantsCard";
import BundleCard from "./BundleCard";
import { availableQty } from "../lib/sales";
import { margin } from "../lib/bundles";
import { lasts, lastsNote } from "../lib/forecast";
import VariantsDialog from "./VariantsDialog";
import { variantsOf } from "../lib/variants";
import RecipeEditor from "./RecipeEditor";
import StatusChip from "./StatusChip";
import ProductTile from "./ProductTile";
import { ModeToggle, StepButton } from "./MovementControls";
import AddProduct from "./AddProduct";
import PrintLabel from "./PrintLabel";
import MoveStock from "./MoveStock";
import PoPlaced from "./PoPlaced";
import { downloadCsv } from "../lib/csv";
import { clockTime, daysBetween, monthDay, shortDate, todayISO } from "../lib/dates";
import { Truck } from "lucide-react";
import { REASONS, newOnHand, money } from "../lib/sampleData";
import { historyFor, KIND_TONE, signedMovement, undoableMovements } from "../lib/inventory";
import { displayValue, fieldValue } from "../lib/customFields";
import { useInventory } from "../state/inventoryContext";
import type { MovementKind, Navigate } from "../types";
import { usePlan } from "../state/planContext";

/** What each kind of change starts on: taking stock out starts small, so one tap can't empty the shelf */
const START_QTY: Record<"in" | "out", number> = { in: 10, out: 1 };
const START_REASON: Record<MovementKind, string> = { in: "Supplier delivery", out: "Sold", count: "Stock count correction" };

const MODES: [MovementKind, string][] = [
  ["in", "Stock in"],
  ["out", "Stock out"],
  ["count", "Set count"],
];

function KeyNumber({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="bg-card border border-line rounded-[14px] p-[18px]">
      <div className="text-sm text-muted">{label}</div>
      <div className="font-display text-[28px] font-bold mt-1 leading-tight">{value}</div>
      {note && <div className="text-[13px] text-muted mt-0.5">{note}</div>}
    </div>
  );
}

const HISTORY_PAGE = 20;

/** "Dec 2, 2026 · 26 days" when it is within a month, otherwise just the date */
function bestBefore(iso: string) {
  const left = daysBetween(todayISO(), iso);
  const date = monthDay(iso, "");
  return { label: left <= 30 ? `${date} · ${left} days` : date, soon: left <= 30 };
}

interface ProductDetailProps {
  productId: string;
  onNavigate: Navigate;
  onReorder: (productId: string) => void;
  onReceive: (productId: string) => void;
  onDelete: (productId: string) => void;
}

export default function ProductDetail({ productId, onNavigate, onReorder, onReceive, onDelete }: ProductDetailProps) {
  const { pro } = usePlan();
  const { forecasts, products, movements, orders, batches: allBatches, recordMovement, undoMovement, updateProduct, makeBatches, addVariants, addBatch, removeBatch, can, business, reserved } = useInventory();
  const [mode, setMode] = useState<MovementKind>("in");
  const [qty, setQty] = useState(10);
  const [reason, setReason] = useState(START_REASON.in);
  const [note, setNote] = useState("");
  const [dialog, setDialog] = useState<"edit" | "label" | "move" | "po" | "recipe" | "variants" | "bundle" | null>(null);
  const [notice, setNotice] = useState("");
  const [canUndo, setCanUndo] = useState(false); // the notice is about a movement that can be taken back
  const [batchForm, setBatchForm] = useState<{ code: string; bestBefore: string; qty: string } | null>(null);
  const [shown, setShown] = useState(HISTORY_PAGE);

  const p = products.find((x) => x.id === productId);
  const held = reserved.get(productId) ?? 0;
  if (!p) {
    return (
      <main className="flex-1 min-w-0 flex flex-col items-start gap-4 px-5 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
        <h1 className="font-display text-[30px] font-bold">Product not found</h1>
        <p className="text-muted">There is no product with SKU {productId}. It may have been removed or the link is wrong.</p>
        <Button onClick={() => onNavigate("products")}>Back to products</Button>
      </main>
    );
  }

  const preview = newOnHand(p.qty, mode, Number.isFinite(qty) ? qty : 0);
  const order = orders[p.id];
  const batches = allBatches
    .filter((b) => b.productId === p.id)
    .sort((a, b) => a.bestBefore.localeCompare(b.bestBefore))
    .map((b) => ({ ...b, ...bestBefore(b.bestBefore) }));
  const history = historyFor(movements, p.id);

  const exportHistory = () => {
    downloadCsv(
      `stavoz-${p.id}-history.csv`,
      ["Date", "Time", "Type", "Quantity", "Unit", "Reason", "Note", "Location", "By"],
      history.map((h) => [h.at.slice(0, 10), clockTime(h.at), { in: "Stock in", out: "Stock out", count: "Count" }[h.kind], h.kind === "out" ? -h.qty : h.qty, h.unit, h.reason, h.note, h.loc, h.who])
    );
  };

  const canSave = Number.isFinite(qty) && (mode === "count" || qty > 0);
  const save = () => {
    if (!canSave) return;
    recordMovement(p.id, { mode, qty, reason, note: note.trim() });
    setNotice(`Saved. ${p.name} is now ${preview} ${p.unit}.`);
    setCanUndo(true);
    setQty(mode === "count" ? preview : START_QTY[mode]);
    setNote("");
  };

  const changeMode = (next: MovementKind) => {
    if (next === mode) return;
    setMode(next);
    setQty(next === "count" ? p.qty : START_QTY[next]);
    setReason(START_REASON[next]);
  };

  const undoLatest = () => {
    if (history[0] && undoMovement(history[0].id)) setNotice("Undone. The quantity is back to what it was.");
    setCanUndo(false);
  };

  // Only a product's latest movement can be taken back, and older counts don't record what they replaced
  const undoable = history[0] && undoableMovements(movements).has(history[0].id) ? history[0].id : null;

  return (
    <main className="page-anim flex-1 min-w-0 flex flex-col gap-5 px-5 pt-4 pb-28 md:px-10 md:pt-8 md:pb-12">
      <button
        type="button"
        onClick={() => onNavigate("products")}
        className="self-start inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-accent hover:text-accent-800 cursor-pointer"
      >
        <ChevronLeft className="w-4 h-4" strokeWidth={2.2} />
        Back to products
      </button>

      <header className="flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <ProductTile initial={p.initial} tint={p.tint} photo={p.photo} className="w-[72px] h-[72px] rounded-2xl text-[30px]" />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[30px] font-bold leading-tight">{p.name}</h1>
              {p.status === "out" && <StatusChip status="out" />}
              {p.status === "low" && <StatusChip status="low" label="Low stock" />}
            </div>
            <p className="mt-1 text-muted text-[15px]">
              SKU {p.id}{p.barcode ? ` · Barcode ${p.barcode}` : ""} · {p.cat} · {p.loc}
            </p>
            {business.customFields.some((f) => fieldValue(p, f)) && (
              <dl className="mt-2 flex flex-wrap gap-2" aria-label="Custom fields">
                {business.customFields
                  .filter((f) => fieldValue(p, f))
                  .map((f) => (
                    <div key={f.id} className="flex gap-1 px-2.5 py-1 rounded-full bg-line-soft text-[13px]">
                      <dt className="text-muted">{f.name}:</dt>
                      <dd className="font-semibold">{displayValue(f, fieldValue(p, f))}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {!order && !p.bundle && can("order") && (
            <Button variant={p.status === "ok" ? "secondary" : "primary"} onClick={() => onReorder(p.id)}>
              Reorder
            </Button>
          )}
          {!p.bundle && <Button onClick={() => onNavigate("scan", { id: p.id })}>Scan to count</Button>}
          {can("editProducts") && !p.bundle && <Button onClick={() => setDialog("move")}>Move stock</Button>}
          {can("editProducts") && <Button onClick={() => setDialog("edit")}>Edit product</Button>}
          {can("editProducts") && !p.recipe && !p.bundle && <Button onClick={() => setDialog("recipe")}>Add recipe</Button>}
          {can("editProducts") && !p.groupId && !p.bundle && <Button onClick={() => setDialog("variants")}>Add sizes or colours</Button>}
          {can("editProducts") && !p.bundle && !p.recipe && p.qty === 0 && <Button onClick={() => setDialog("bundle")}>Make it a bundle</Button>}
          <Button variant="outline" onClick={() => setDialog("label")}>Print label</Button>
        </div>
      </header>

      {order && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl bg-line-soft">
          <Truck className="w-5 h-5 text-navy-700 shrink-0" aria-hidden="true" />
          <p className="flex-1 min-w-[200px] text-sm">
            <strong>On order:</strong> PO #{order.po} · {order.qty} {order.unit} from {order.supplier} · due {shortDate(order.due)}
          </p>
          <Button className="px-4 text-sm" onClick={() => setDialog("po")}>
            Send PO
          </Button>
          <Button variant="primary" className="px-4 text-sm" onClick={() => onReceive(p.id)}>
            Receive
          </Button>
        </div>
      )}

      {notice && (
        <div role="status" className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          <span className="flex-1">{notice}</span>
          {canUndo && undoable && (
            <button type="button" onClick={undoLatest} className="underline underline-offset-2 cursor-pointer">
              Undo
            </button>
          )}
        </div>
      )}

      <section aria-label="Key numbers" className="anim-stagger grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <KeyNumber
          label={p.bundle ? "Can sell" : "On hand"}
          value={`${p.qty} ${p.unit}`}
          note={!p.bundle && held > 0 ? `${availableQty(p.qty, held)} available · ${held} held for orders` : undefined}
        />
        {!p.bundle && <KeyNumber label="Reorder at" value={`${p.reorder} ${p.unit}`} />}
        {!p.bundle &&
          pro &&
          (forecasts[p.id] ? (
            <KeyNumber label="Lasts about" value={lasts(forecasts[p.id].daysLeft)} note={lastsNote(forecasts[p.id], p.unit, !!orders[p.id], todayISO())} />
          ) : (
            <KeyNumber label="Lasts about" value="—" note="Not used in the last 4 weeks" />
          ))}
        <KeyNumber label={p.bundle ? "Items cost" : "Unit cost"} value={money(p.unitCost)} />
        {p.price ? (
          <KeyNumber label="Selling price" value={money(p.price)} note={`${Math.round((margin(p.price, p.unitCost) ?? 0) * 100)}% margin · ${money(p.price - p.unitCost)} profit each`} />
        ) : (
          !p.bundle && <KeyNumber label="Stock value" value={p.value} />
        )}
      </section>

      <div className="anim-stagger flex flex-wrap items-start gap-4">
        {!p.bundle && (
        <section
          aria-labelledby="adj-h"
          className="flex-[1_1_340px] bg-card border border-line rounded-[14px] p-5 flex flex-col gap-4"
        >
          <div className="box-head mb-0!">
            <h2 id="adj-h" className="text-lg font-bold">Update stock</h2>
          </div>
          <ModeToggle modes={MODES} value={mode} onChange={changeMode} />
          <div>
            <div className="text-sm font-semibold mb-2">Quantity</div>
            <div className="flex items-center gap-3">
              <StepButton dir="down" onClick={() => setQty((n) => Math.max(0, (Number.isFinite(n) ? n : 0) - 1))} />
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={Number.isFinite(qty) ? qty : ""}
                onChange={(e) => setQty(e.target.value === "" ? NaN : Math.max(0, Number(e.target.value)))}
                onFocus={(e) => e.target.select()}
                aria-label={`Quantity, ${p.unit}`}
                className="w-24 h-12 px-2 rounded-[10px] border border-input bg-white text-center font-display text-[28px] font-bold text-ink outline-none focus:border-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <StepButton dir="up" onClick={() => setQty((n) => (Number.isFinite(n) ? n : 0) + 1)} />
              <span className="text-sm text-muted">{p.unit}</span>
            </div>
          </div>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            Reason
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink"
            >
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            Note (optional)
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. PO #1045 from Prairie Mills"
              className="h-11 px-3 rounded-[10px] border border-input text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
            />
          </label>
          <div className="text-sm text-muted">
            New on-hand:{" "}
            <strong className="text-ink">
              {preview} {p.unit}
            </strong>
          </div>
          <button
            type="button"
            onClick={save}
            disabled={!canSave}
            className="h-12 rounded-[10px] bg-accent hover:bg-accent-800 text-white text-base font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Save movement
          </button>
        </section>
        )}

        <div className="flex-[2_1_480px] min-w-0 flex flex-col gap-4">
          <RecordChat conv={`product:${p.id}`} title={p.name} what="product" />
          {p.bundle && (
            <BundleCard
              product={{ ...p, bundle: p.bundle }}
              products={products}
              canEdit={can("editProducts")}
              onEdit={() => setDialog("bundle")}
              onSell={(n) => {
                recordMovement(p.id, { mode: "out", qty: n, reason: "Sold", note: "" });
                setNotice(`Recorded ${n} sold. Each item in the bundle was taken out of stock.`);
                setCanUndo(false);
              }}
            />
          )}
          {p.groupId && <VariantsCard product={p} variants={variantsOf(products, p)} canEdit={can("editProducts")} onAdd={() => setDialog("variants")} />}
          {p.recipe && (
            <RecipeCard
              product={{ ...p, recipe: p.recipe }}
              products={products}
              canEdit={can("editProducts")}
              onEdit={() => setDialog("recipe")}
              onMake={(n) => {
                const made = Math.round(p.recipe!.makes * n * 1000) / 1000;
                makeBatches(p.id, n);
                setNotice(`Made ${made} ${p.unit}. The ingredients were taken out of stock.`);
                setCanUndo(false);
              }}
            />
          )}
          {!p.bundle && (
          <section aria-labelledby="bat-h" className="bg-card border border-line rounded-[14px] p-5">
            <div className="box-head flex justify-between items-center gap-3">
              <div>
                <h2 id="bat-h" className="text-lg font-bold">Best-before dates</h2>
                <p className="text-[13px] text-muted">Batches with a date get an alert before they expire.</p>
              </div>
              {!batchForm && (
                <Button className="px-3.5 text-sm" onClick={() => setBatchForm({ code: "", bestBefore: "", qty: String(p.qty || 1) })}>
                  Add batch
                </Button>
              )}
            </div>
            {batchForm && (
              <form
                className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_90px_auto] gap-3 items-end p-3 mb-3 rounded-xl bg-table-head"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!batchForm.bestBefore) return;
                  addBatch({ productId: p.id, code: batchForm.code.trim() || "—", bestBefore: batchForm.bestBefore, qty: Math.max(0, Number(batchForm.qty) || 0), loc: p.loc });
                  setBatchForm(null);
                }}
              >
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Batch or lot <span className="sr-only">(optional)</span>
                  <input value={batchForm.code} onChange={(e) => setBatchForm({ ...batchForm, code: e.target.value })} placeholder="Optional" className="h-11 px-3 rounded-[10px] border border-input bg-white font-normal" />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Best before
                  <input type="date" required value={batchForm.bestBefore} onChange={(e) => setBatchForm({ ...batchForm, bestBefore: e.target.value })} className="h-11 px-3 rounded-[10px] border border-input bg-white font-normal" />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Qty
                  <input type="number" min="0" inputMode="numeric" value={batchForm.qty} onChange={(e) => setBatchForm({ ...batchForm, qty: e.target.value })} className="h-11 px-3 rounded-[10px] border border-input bg-white font-normal" />
                </label>
                <div className="flex gap-2">
                  <Button type="button" onClick={() => setBatchForm(null)}>Cancel</Button>
                  <Button type="submit" variant="primary">Save</Button>
                </div>
              </form>
            )}
            {batches.length === 0 && !batchForm && <p className="py-3 border-t border-line-soft text-sm text-muted">No dated batches. Add one for anything that expires.</p>}
            {batches.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] border-collapse text-sm">
                  <thead>
                    <tr className="text-left text-muted">
                      <th scope="col" className="py-2 font-semibold">Batch</th>
                      <th scope="col" className="py-2 px-2 font-semibold">Location</th>
                      <th scope="col" className="py-2 px-2 font-semibold">Best before</th>
                      <th scope="col" className="py-2 font-semibold text-right">Qty</th>
                      <th scope="col" className="py-2 w-12"><span className="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => (
                      <tr key={b.id} className="border-t border-line-soft">
                        <td className="py-3 font-semibold">{b.code}</td>
                        <td className="py-3 px-2">{b.loc}</td>
                        <td className={`py-3 px-2 ${b.soon ? "font-semibold text-warning" : ""}`}>{b.label}</td>
                        <td className="py-3 text-right">{b.qty}</td>
                        <td className="py-1 text-right">
                          <button
                            type="button"
                            onClick={() => removeBatch(b.id)}
                            aria-label={`Batch ${b.code} used up or thrown away, remove it`}
                            title="Used up or thrown away"
                            className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-muted hover:bg-line-soft hover:text-ink cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          )}

          <section aria-labelledby="his-h" className="bg-card border border-line rounded-[14px] p-5">
            <div className="box-head mb-1! flex justify-between items-center">
              <h2 id="his-h" className="text-lg font-bold">Stock history</h2>
              <Button className="px-3.5 text-sm" onClick={exportHistory} disabled={history.length === 0}>
                Export
              </Button>
            </div>
            {history.length === 0 && <p className="py-6 border-t border-line-soft text-sm text-muted">No movements recorded yet.</p>}
            {history.slice(0, shown).map((h) => (
              <div
                key={h.id}
                className="grid grid-cols-[56px_minmax(0,1fr)_auto] sm:grid-cols-[64px_minmax(0,1fr)_90px_110px] gap-3 items-center py-3 border-t border-line-soft text-sm"
              >
                <div className={`font-display text-[17px] font-bold ${KIND_TONE[h.kind]}`}>{signedMovement(h)}</div>
                <div className="min-w-0">
                  <div className="font-semibold">{h.reason}</div>
                  <div className="text-muted text-[13px]">{h.note}</div>
                </div>
                <div className="hidden sm:block text-muted">{h.who}</div>
                <div className="text-muted text-right">
                  {h.when}
                  {h.id === undoable && (
                    <button
                      type="button"
                      onClick={() => {
                        if (undoMovement(h.id)) setNotice("Undone. The quantity is back to what it was.");
                        setCanUndo(false);
                      }}
                      className="block ml-auto text-[13px] font-semibold text-navy-700 hover:underline cursor-pointer"
                    >
                      Undo
                    </button>
                  )}
                </div>
              </div>
            ))}
            {history.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + HISTORY_PAGE)}
                className="w-full pt-3 border-t border-line-soft text-sm font-semibold text-navy-700 hover:underline cursor-pointer"
              >
                Show older ({history.length - shown} more)
              </button>
            )}
          </section>
        </div>
      </div>
      {dialog === "bundle" && (
        <RecipeEditor
          bundle
          product={p}
          products={products}
          onClose={() => setDialog(null)}
          onSave={(recipe) => {
            updateProduct(p.id, { bundle: recipe?.lines });
            setDialog(null);
            setNotice(recipe ? "Bundle saved. It's available as long as its items are in stock." : "It's a regular product again.");
            setCanUndo(false);
          }}
        />
      )}
      {dialog === "variants" && (
        <VariantsDialog
          product={p}
          onClose={() => setDialog(null)}
          onSave={(options, baseOption) => {
            const ids = addVariants(p.id, options, baseOption);
            setDialog(null);
            setNotice(ids.length === 1 ? `Added 1 variant (${ids[0]}).` : `Added ${ids.length} variants (${ids.join(", ")}).`);
            setCanUndo(false);
          }}
        />
      )}
      {dialog === "recipe" && (
        <RecipeEditor
          product={p}
          products={products}
          onClose={() => setDialog(null)}
          onSave={(recipe) => {
            updateProduct(p.id, { recipe });
            setDialog(null);
            setNotice(recipe ? "Recipe saved." : "Recipe removed.");
            setCanUndo(false);
          }}
        />
      )}
      {dialog === "edit" && (
        <AddProduct
          product={p}
          onClose={() => setDialog(null)}
          onDelete={(id) => {
            setDialog(null);
            onDelete(id);
          }}
          onSave={(id, changes) => {
            updateProduct(id, changes);
            setDialog(null);
            setNotice("Changes saved.");
          }}
        />
      )}
      {dialog === "label" && <PrintLabel product={p} onClose={() => setDialog(null)} />}
      {dialog === "po" && order && <PoPlaced po={order.po} justPlaced={false} onClose={() => setDialog(null)} />}
      {dialog === "move" && (
        <MoveStock
          product={p}
          onClose={() => setDialog(null)}
          onDone={(message, id) => {
            setDialog(null);
            setCanUndo(false);
            setNotice(id === p.id ? message : `${message} It's listed there as ${id}.`);
          }}
        />
      )}
    </main>
  );
}
