import { STATUS_LABELS } from "./sales";
import type { SalesOrder } from "../types";
import type { Member } from "../state/teamChatContext";
import type { Suggestion } from "../components/ChatThread";

const digits = (s: string) => s.replace(/\D/g, "");

/** The order a "#1042" points at */
export const orderFor = (sales: SalesOrder[], token: string) => sales.find((o) => digits(o.number) === digits(token) && digits(token) !== "");

export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

/** What to offer while typing: @someone in the team, or #an order */
export function teamSuggestions(word: string, members: Member[], me: string, sales: SalesOrder[]): Suggestion[] {
  const q = word.slice(1).toLowerCase();
  if (word.startsWith("@"))
    return members
      .filter((m) => m.id !== me && m.name.toLowerCase().includes(q))
      .map((m) => ({ key: m.id, insert: `@${firstName(m.name)}`, label: <span><b>@{firstName(m.name)}</b> <span className="text-muted">{m.name} · {m.role}</span></span> }));
  return sales
    .filter((o) => !q || (digits(q) !== "" && digits(o.number).startsWith(digits(q))) || o.customer.toLowerCase().includes(q))
    .slice(0, 6)
    .map((o) => ({ key: o.id, insert: `#${digits(o.number)}`, label: <span><b>#{digits(o.number)}</b> <span className="text-muted">{o.customer} · {STATUS_LABELS[o.status]}</span></span> }));
}
