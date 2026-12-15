import { useState } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, Check, CircleCheck } from "lucide-react";
import Button from "./Button";
import PoPlaced from "./PoPlaced";
import { addDays, monthDay, todayISO } from "../lib/dates";
import { money } from "../lib/sampleData";
import { draftTotal, NO_SUPPLIER, toOrder, type Draft, type NeedRow } from "../lib/agent";
import { useInventory } from "../state/inventoryContext";

/** What the agent did, ticked off, above its answer */
export function Steps({ steps }: { steps: string[] }) {
  return (
    <ul aria-label="What Ask Stavoz did" className="flex flex-col gap-0.5 text-[13px] text-muted mb-2">
      {steps.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {s}
        </li>
      ))}
    </ul>
  );
}

const PERIODS = [7, 14, 21, 28];
const SHOWN = 8;
const rate = (n: number) => (n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));

/** The forecast table: what each item sells, what's here, what to order to last the period. The period can change here, without asking again. */
export function ForecastCard({ days, rows, onDays, onDraft }: { days: number; rows: NeedRow[]; onDays: (d: number) => void; onDraft: () => void }) {
  const today = todayISO();
  const [all, setAll] = useState(false);
  const toOrder = rows.filter((r) => r.order > 0 && !r.made).length;
  const toMake = rows.filter((r) => r.order > 0 && r.made).length;
  const runs = (d: string) => (d <= today ? "Runs out today" : `Runs out ${monthDay(d, today.slice(0, 4))}`);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <div className="flex flex-col gap-3 mt-3">
      <div role="group" aria-label="Forecast for" className="flex flex-wrap gap-1.5">
        {[...new Set([...PERIODS, days])]
          .sort((a, b) => a - b)
          .map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === days}
              onClick={() => onDays(d)}
              className={`min-h-9 px-3 rounded-full text-[13px] font-semibold border cursor-pointer ${d === days ? "bg-navy text-white border-navy" : "border-line bg-white hover:bg-line-soft"}`}
            >
              {d % 7 === 0 ? `${d / 7} ${d === 7 ? "week" : "weeks"}` : `${d} days`}
            </button>
          ))}
      </div>
      <p className="text-[13px] text-muted">
        Until {monthDay(addDays(today, days), today.slice(0, 4))} · {toOrder} to order{toMake > 0 && ` · ${toMake} to make`}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm">Nothing has sold in the last 8 weeks, so there's nothing to forecast yet.</p>
      ) : (
        <div className="border border-line rounded-xl overflow-hidden text-[13px]">
          <table className="w-full table-fixed">
            <thead className="bg-table-head text-muted text-left">
              <tr>
                <th className="font-semibold px-2.5 py-2 w-[44%]">Item</th>
                <th className="font-semibold px-1 py-2">Sells</th>
                <th className="font-semibold px-1 py-2">Have</th>
                <th className="font-semibold px-2.5 py-2 text-right">Order</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-line-soft align-top">
                  <td className="px-2.5 py-2">
                    <span className="block font-semibold text-ink break-words">{r.name}</span>
                    {r.short ? null : r.runsOut ? (
                      <span className={`block ${r.order > 0 ? "text-danger" : "text-muted"}`}>{runs(r.runsOut)}</span>
                    ) : r.onOrder > 0 ? (
                      <span className="block text-muted">{r.onOrder} on order</span>
                    ) : null}
                  </td>
                  {r.short ? (
                    <td colSpan={3} className="px-1 py-2 text-muted">
                      Not enough history yet ({r.short} {r.short === 1 ? "day" : "days"})
                    </td>
                  ) : (
                    <>
                      <td className="px-1 py-2 whitespace-nowrap">
                        {rate(r.perDay)}/day
                        {r.trend === "up" && <ArrowUp className="inline w-3.5 h-3.5 text-danger ml-0.5" aria-label="selling faster" />}
                        {r.trend === "down" && <ArrowDown className="inline w-3.5 h-3.5 text-success ml-0.5" aria-label="selling slower" />}
                      </td>
                      <td className="px-1 py-2">{r.have}</td>
                      <td className="px-2.5 py-2 text-right font-bold">
                        {r.made && r.order > 0 ? <span className="font-semibold text-muted">Make {r.order}</span> : r.order}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">From the last 8 weeks of stock movements; recent weeks count more. Includes stock on order and each supplier's delivery time.</p>
      <div className="flex flex-wrap gap-2">
        {toOrder > 0 && (
          <Button variant="primary" className="text-sm px-3.5" onClick={onDraft}>
            Draft POs for these
          </Button>
        )}
        {rows.length > SHOWN && (
          <Button className="text-sm px-3.5 bg-white" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `See all ${rows.length} items`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** One supplier's purchase order draft: nothing is created until Create is tapped */
export function DraftCard({ draft }: { draft: Draft }) {
  const { nextPo, placeOrders, can } = useInventory();
  const [lines, setLines] = useState(draft.lines);
  const [editing, setEditing] = useState(false);
  const [placed, setPlaced] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const total = draftTotal({ lines });
  const noSupplier = draft.supplier === NO_SUPPLIER;

  function create() {
    const po = nextPo;
    const order = toOrder({ ...draft, lines }, po);
    if (!order.length) return;
    placeOrders(order);
    setPlaced(po);
    setEditing(false);
  }

  return (
    <section aria-label={`Draft for ${draft.supplier}`} className={`rounded-xl border px-3 py-2.5 ${placed ? "border-success-border bg-success-100/40" : "border-line bg-white"}`}>
      <div className="flex justify-between gap-3 font-semibold">
        <span>{draft.supplier}</span>
        {!noSupplier && <span>{money(total)}</span>}
      </div>
      <ul className="flex flex-col gap-1 mt-1.5 text-[13px]">
        {lines.map((l, i) => (
          <li key={l.id} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              {l.name} <span className="text-muted">· {l.left} left</span>
            </span>
            {editing ? (
              <input
                type="number"
                min="0"
                step={l.pack?.size ?? 1}
                aria-label={`How many ${l.name}`}
                value={l.qty}
                onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x)))}
                className="w-20 h-9 px-2 rounded-lg border border-input text-right"
              />
            ) : (
              <span className="shrink-0">
                × {l.qty} {l.unit}
              </span>
            )}
          </li>
        ))}
      </ul>
      {noSupplier ? (
        <p className="text-[13px] text-muted mt-2">
          No supplier is set for these, so they can't go on a purchase order yet.{" "}
          <Link to="/products" className="font-semibold text-navy-700 hover:underline">
            Set suppliers in Products
          </Link>
        </p>
      ) : placed ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-success font-semibold mt-2">
          <CircleCheck className="w-4 h-4" aria-hidden="true" /> Created PO #{placed} ·{" "}
          <button type="button" onClick={() => setSending(true)} className="underline underline-offset-2 cursor-pointer">
            Send to supplier
          </button>
        </p>
      ) : can("order") ? (
        <div className="flex flex-wrap gap-2 mt-2.5">
          <Button variant="primary" className="text-sm px-3.5" disabled={total <= 0 && lines.every((l) => l.qty === 0)} onClick={create}>
            Create PO
          </Button>
          <Button className="text-sm px-3.5 bg-white" onClick={() => setEditing(!editing)}>
            {editing ? "Done" : "Edit first"}
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-muted mt-2">Ask the owner to create it: your role can't place orders.</p>
      )}
      {sending && placed !== null && <PoPlaced po={placed} onClose={() => setSending(false)} />}
    </section>
  );
}

export function DraftList({ drafts }: { drafts: Draft[] }) {
  if (!drafts.length) return null;
  return (
    <div className="flex flex-col gap-2 mt-3">
      {drafts.map((d) => (
        <DraftCard key={d.supplier} draft={d} />
      ))}
    </div>
  );
}
