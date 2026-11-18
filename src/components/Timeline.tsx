import { Check } from "lucide-react";
import { when } from "../lib/dates";
import type { PoEvent } from "../types";

/** A row of steps (Ordered → Packed → …), each ticked when done, with when it happened */
export function Steps({ steps }: { steps: { label: string; at?: string; done: boolean }[] }) {
  return (
    <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex flex-col items-center text-center gap-1.5 px-1">
          {i > 0 && <span aria-hidden="true" className={`absolute top-[11px] right-1/2 w-full h-[3px] ${s.done ? "bg-success" : "bg-line"}`} />}
          <span
            aria-hidden="true"
            className={`relative z-10 w-6 h-6 rounded-full grid place-items-center border-2 ${s.done ? "bg-success border-success text-white" : "bg-white border-line text-transparent"}`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={3} />
          </span>
          <span className={`text-[13px] font-semibold ${s.done ? "text-ink" : "text-muted"}`}>
            {s.label}
            <span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span>
          </span>
          <span className="text-[12px] text-muted leading-tight min-h-[1em]">{s.at ? when(s.at) : ""}</span>
        </li>
      ))}
    </ol>
  );
}

/** Everything that happened, newest first, behind "Show history" */
export function History({ events }: { events: PoEvent[] }) {
  if (!events.length) return null;
  return (
    <details className="group text-sm">
      <summary className="min-h-11 flex items-center font-semibold text-navy-700 cursor-pointer select-none list-none">
        <span className="group-open:hidden">Show history</span>
        <span className="hidden group-open:inline">Hide history</span>
      </summary>
      <ol className="flex flex-col gap-2.5 border-l-2 border-line pl-4 ml-1">
        {events.map((e, i) => (
          <li key={i}>
            <span className="block">{e.what}</span>
            <span className="text-[13px] text-muted">
              {when(e.at) || "Before tracking was added"}
              {e.who ? ` · ${e.who}` : ""}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
