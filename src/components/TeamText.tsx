import { Fragment, type ReactNode } from "react";
import { ShoppingBag } from "lucide-react";
import { STATUS_LABELS } from "../lib/sales";
import type { SalesOrder } from "../types";
import type { Member } from "../state/teamChatContext";

import { firstName, orderFor } from "../lib/teamSuggest";

/**
 * A team message's text: "#1042" becomes a link to that order (with a small card for the first one), and
 * "@Name" of someone in the team is highlighted.
 */
export function TeamText({ text, mine, sales, members, onOpenOrder, card = true }: { text: string; mine: boolean; sales: SalesOrder[]; members: Member[]; onOpenOrder: (o: SalesOrder) => void; card?: boolean }) {
  const names = new Set(members.flatMap((m) => [firstName(m.name).toLowerCase(), m.name.toLowerCase()]));
  const parts = text.split(/(#\d{2,9}\b|@[^\s@#.,!?;:]+)/g);
  let first: SalesOrder | undefined;
  const out: ReactNode[] = parts.map((p, i) => {
    if (p.startsWith("#")) {
      const o = orderFor(sales, p);
      if (!o) return p;
      first ??= o;
      return (
        <button
          key={i}
          type="button"
          onClick={() => onOpenOrder(o)}
          className={`inline-flex items-center gap-1 px-1.5 rounded-md font-semibold cursor-pointer ${mine ? "bg-white/15 text-white" : "bg-[#E3E8F4] text-navy"}`}
        >
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
          {p}
        </button>
      );
    }
    if (p.startsWith("@") && names.has(p.slice(1).toLowerCase())) return <span key={i} className={`font-semibold ${mine ? "text-coral-light" : "text-accent"}`}>{p}</span>;
    return <Fragment key={i}>{p}</Fragment>;
  });
  const o = first as SalesOrder | undefined;
  return (
    <>
      {out}
      {card && o && (
        <button
          type="button"
          onClick={() => onOpenOrder(o)}
          className={`block w-full mt-2 text-left rounded-lg px-3 py-2 text-[13px] cursor-pointer ${mine ? "bg-white/10" : "bg-cream border border-line"}`}
        >
          <span className="block font-bold">
            Order {o.number.startsWith("#") ? o.number : `#${o.number}`} · {o.customer}
          </span>
          <span className={mine ? "text-navy-text" : "text-muted"}>
            {STATUS_LABELS[o.status]} · {o.lines.reduce((n, l) => n + l.qty, 0)} items
          </span>
          <span className={`block font-semibold ${mine ? "text-coral-light" : "text-accent"}`}>Open order →</span>
        </button>
      )}
    </>
  );
}

