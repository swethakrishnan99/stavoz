import { useState } from "react";
import { Check, PackageCheck, PackageX, Undo2, X } from "lucide-react";
import Button from "./Button";
import { dayLabel, clockTime } from "../lib/dates";
import { returnPreset } from "../lib/sales";
import type { SaleReturn, SalesOrder } from "../types";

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
}

/**
 * A return the customer asked for in the store: what's coming back and why, then the shop's next step.
 * Asked for: approve or decline. Approved: when the parcel arrives, check it and put it back in stock,
 * or keep it out (damaged, not resellable). Nothing goes back in stock until the shop says so.
 */
export default function ReturnCard({ order, ret, busy, onApprove, onDecline, onPutBack, onKeepOut }: Props) {
  const [declining, setDeclining] = useState(false);
  const [keepingOut, setKeepingOut] = useState(false);
  const [note, setNote] = useState("");
  const waiting = ret.status === "requested";
  const check = (ret.status === "approved" || ret.status === "closed") && !ret.checked;
  const canPutBack = Object.keys(returnPreset(order, ret)).length > 0;
  const tone = waiting ? "border-warning-border bg-warning-100" : check ? "border-[#85B7EB] bg-[#E6F1FB]" : "border-line bg-table-head";
  const titleTone = waiting ? "text-warning" : check ? "text-[#0C447C]" : "text-ink";

  return (
    <div role="group" aria-label={`${HEAD[ret.status]}${ret.name ? ` ${ret.name}` : ""}`} className={`flex flex-col gap-3 px-4 py-3.5 rounded-xl border text-sm ${tone}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className={`flex items-center gap-1.5 font-bold ${titleTone}`}>
          <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          {check ? (ret.status === "closed" ? "Returned: check the items" : "Return approved: on its way back") : HEAD[ret.status]}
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

      {ret.status === "declined" && ret.declineNote && <p className="text-[13px] text-muted">You told the customer: “{ret.declineNote}”</p>}
      {ret.checked && (
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
          <Check className="w-4 h-4" aria-hidden="true" />
          {ret.checked === "restocked" ? "Checked and put back in stock" : "Checked, kept out of stock"}
        </p>
      )}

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
