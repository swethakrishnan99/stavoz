import { useEffect, useState } from "react";
import { Check, PackageCheck, PackageX, Undo2, X } from "lucide-react";
import Button from "./Button";
import { dayLabel, clockTime } from "../lib/dates";
import { returnPreset } from "../lib/sales";
import { money } from "../lib/sampleData";
import type { SaleReturn, SalesOrder } from "../types";
import type { RefundQuote } from "../lib/shopifyApi";

/** Refunding from Stavoz: Shopify works out the amount, then sends it back and closes the return */
export interface RefundActions {
  quote: () => Promise<RefundQuote>;
  refund: (shipping: boolean, deduct: number) => Promise<void>;
  later: () => void;
}

const cash = (n: number, currency: string) => {
  try {
    return n.toLocaleString("en-CA", { style: "currency", currency: currency || "CAD", currencyDisplay: "narrowSymbol" });
  } catch {
    return `$${n.toFixed(2)}`;
  }
};

const HEAD: Record<SaleReturn["status"], string> = {
  requested: "Return requested",
  approved: "Return approved",
  declined: "Return declined",
  closed: "Return closed",
  cancelled: "Return cancelled",
};

interface Props {
  order: SalesOrder;
  ret: SaleReturn;
  busy: boolean;
  onApprove: () => void;
  onDecline: (note: string) => void;
  onPutBack: () => void;
  onKeepOut: () => void;
  /** Given for a store's return the shop can refund from here */
  refund?: RefundActions;
}

/**
 * A return the customer asked for in the store: what's coming back and why, then the shop's next step.
 * Asked for: approve or decline. Approved: when the parcel arrives, check it and put it back in stock,
 * or keep it out (damaged, not resellable). Nothing goes back in stock until the shop says so.
 */
export default function ReturnCard({ order, ret, busy, onApprove, onDecline, onPutBack, onKeepOut, refund }: Props) {
  const [declining, setDeclining] = useState(false);
  const [keepingOut, setKeepingOut] = useState(false);
  const [note, setNote] = useState("");
  const waiting = ret.status === "requested";
  const check = (ret.status === "approved" || ret.status === "closed") && !ret.checked;
  const canPutBack = Object.keys(returnPreset(order, ret)).length > 0;
  const refunding = !!refund && !!ret.checked && ret.status === "approved" && ret.refunded === undefined && !ret.refundLater;
  const tone = waiting ? "border-warning-border bg-warning-100" : check ? "border-[#85B7EB] bg-[#E6F1FB]" : refunding ? "border-line bg-white" : "border-line bg-table-head";
  const titleTone = waiting ? "text-warning" : check ? "text-[#0C447C]" : "text-ink";

  return (
    <div role="group" aria-label={`${HEAD[ret.status]}${ret.name ? ` ${ret.name}` : ""}`} className={`flex flex-col gap-3 px-4 py-3.5 rounded-xl border text-sm ${tone}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className={`flex items-center gap-1.5 font-bold ${titleTone}`}>
          <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          {check ? (ret.status === "closed" ? "Returned: check the items" : "Return approved: on its way back") : refunding ? "Refund the customer" : HEAD[ret.status]}
        </p>
        <p className="text-[13px] text-muted">
          {ret.name ? `${ret.name} · ` : ""}asked {dayLabel(ret.at.slice(0, 10))}, {clockTime(ret.at)}
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {ret.lines.map((l, i) => (
          <li key={`${l.uid ?? l.name}-${i}`}>
            <span className="font-semibold">
              {l.qty} × {l.name}
            </span>
            {!l.productId && <span className="text-warning font-semibold"> · not in Stavoz</span>}
            {l.reason && <span className="block text-[13px]">Reason: {l.reason}</span>}
            {l.note && <span className="block text-[13px] text-muted">The customer wrote: “{l.note}”</span>}
          </li>
        ))}
      </ul>

      {ret.label && (
        <p className="text-[13px]">
          <span className="font-semibold">Return label sent</span> · {ret.label.carrier} {ret.label.tracking} · {ret.labelPaidBy === "customer" ? `customer pays ${money(ret.label.cost)}` : `shop pays ${money(ret.label.cost)}`}
        </p>
      )}
      {ret.status === "declined" && ret.declineNote && <p className="text-[13px] text-muted">You told the customer: “{ret.declineNote}”</p>}
      {ret.checked && (
        <p className="flex items-start gap-1.5 text-[13px] font-semibold text-muted">
          <Check className="w-4 h-4 mt-px shrink-0" aria-hidden="true" />
          {[
            ret.checked === "restocked" ? "Checked and put back in stock" : "Checked, kept out of stock",
            ...(ret.refunded !== undefined ? [ret.refunded > 0 ? `Refunded ${money(ret.refunded)}` : "Refunded", "Return closed"] : ret.refundLater && ret.status === "approved" ? ["Refund in Shopify"] : []),
          ].join(" · ")}
        </p>
      )}

      {refunding && <RefundStep actions={refund!} labelFee={ret.label && ret.labelPaidBy === "customer" ? ret.label.cost : 0} />}

      {waiting &&
        (declining ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              Message to the customer <span className="font-normal text-muted">(optional, Shopify emails it)</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Opened food can't be returned, sorry."
                className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button className="text-sm px-3.5 text-danger border-danger-border hover:bg-danger-100" disabled={busy} onClick={() => onDecline(note)}>
                <X className="w-4 h-4" /> Decline return
              </Button>
              <Button className="text-sm px-3.5" onClick={() => setDeclining(false)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" className="text-sm px-3.5" disabled={busy} onClick={onApprove}>
                <Check className="w-4 h-4" /> Approve
              </Button>
              <Button className="text-sm px-3.5 bg-white" disabled={busy} onClick={() => setDeclining(true)}>
                <X className="w-4 h-4" /> Decline
              </Button>
            </div>
            <p className="text-[13px] text-muted">Shopify emails the customer your answer. Nothing goes back in stock until the items arrive and you check them.</p>
          </div>
        ))}

      {check &&
        (keepingOut ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[180px] text-[13px] font-semibold">Keep these out of stock? Use this for damaged or unsellable items.</span>
            <Button className="text-sm px-3.5 bg-white" onClick={() => setKeepingOut(false)}>
              Back
            </Button>
            <Button className="text-sm px-3.5 bg-white" onClick={onKeepOut}>
              <PackageX className="w-4 h-4" /> Keep out of stock
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-[13px]">When the items arrive, check them. Put them back in stock only if they can be sold again.</p>
            <div className="flex flex-wrap gap-2">
              {canPutBack && (
                <Button variant="primary" className="text-sm px-3.5" onClick={onPutBack}>
                  <PackageCheck className="w-4 h-4" /> Put back in stock
                </Button>
              )}
              <Button className="text-sm px-3.5 bg-white" onClick={() => setKeepingOut(true)}>
                <PackageX className="w-4 h-4" /> Don't put back
              </Button>
            </div>
          </div>
        ))}
    </div>
  );
}

/** Shopify's refund for the items (and the shipping, if ticked), then one tap sends it back and closes the return */
function RefundStep({ actions, labelFee }: { actions: RefundActions; labelFee: number }) {
  const [quote, setQuote] = useState<RefundQuote | null>(null);
  const [problem, setProblem] = useState("");
  const [shipping, setShipping] = useState(true);
  const [sending, setSending] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    actions.quote().then(
      (q) => live && setQuote(q),
      (e: Error) => live && setProblem(e.message)
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per try
  }, [tries]);

  const withShip = shipping && !!quote && quote.shipping > 0;
  const before = quote ? quote.items + (withShip ? quote.shipping : 0) : 0;
  const fee = Math.min(labelFee, before); // never more than what's going back
  const total = Math.max(0, Math.round((before - fee) * 100) / 100);

  async function send() {
    setSending(true);
    setProblem("");
    try {
      await actions.refund(withShip, Math.round(fee * 100) / 100);
    } catch (e) {
      setProblem((e as Error).message);
      setSending(false);
    }
  }

  if (!quote)
    return (
      <div className="flex flex-col gap-2">
        {problem ? (
          <>
            <p role="alert" className="text-[13px] text-danger">
              Couldn't work out the refund. {problem}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button className="text-sm px-3.5 bg-white" onClick={() => (setProblem(""), setTries((t) => t + 1))}>
                Try again
              </Button>
              <Button className="text-sm px-3.5 bg-white" onClick={actions.later}>
                Refund later in Shopify
              </Button>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-muted">Working out the refund…</p>
        )}
      </div>
    );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1 text-[13px]">
        <div className="flex justify-between gap-3">
          <span>Items{quote.items > 0 ? "" : " (nothing paid)"}</span>
          <span>{cash(quote.items, quote.currency)}</span>
        </div>
        {quote.shipping > 0 && (
          <label className="flex justify-between gap-3 cursor-pointer">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={shipping} onChange={(e) => setShipping(e.target.checked)} className="w-4 h-4 accent-navy" />
              Shipping
            </span>
            <span className={shipping ? "" : "text-muted line-through"}>{cash(quote.shipping, quote.currency)}</span>
          </label>
        )}
        {fee > 0 && (
          <div className="flex justify-between gap-3 text-danger">
            <span>Return label (customer pays)</span>
            <span>−{cash(fee, quote.currency)}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 border-t border-line pt-1.5 mt-0.5 text-sm font-bold">
          <span>Refund</span>
          <span>{cash(total, quote.currency)}</span>
        </div>
      </div>
      <p className="text-[13px] text-muted">
        {total > 0 ? "Shopify sends it back to how the customer paid, closes the return and emails them." : "The return label costs as much as the refund, so nothing goes back. Shopify closes the return."}
      </p>
      {problem && (
        <p role="alert" className="text-[13px] text-danger">
          The refund didn't go through. {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" className="text-sm px-3.5" disabled={sending} onClick={() => void send()}>
          {sending ? (total > 0 ? "Refunding…" : "Closing…") : total > 0 ? `Refund ${cash(total, quote.currency)}` : "Close return"}
        </Button>
        <Button className="text-sm px-3.5 bg-white" disabled={sending} onClick={actions.later}>
          Refund later in Shopify
        </Button>
      </div>
    </div>
  );
}
