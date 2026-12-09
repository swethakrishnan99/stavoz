import { LayoutGrid, List, Search } from "lucide-react";
import { DATE_RANGES, type DateRange, type View } from "../lib/listView";

const box = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] text-ink outline-none focus:border-ink";

interface ListToolsProps {
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
  range: DateRange;
  onRange: (r: DateRange) => void;
  custom: { from?: string; to?: string };
  onCustom: (c: { from?: string; to?: string }) => void;
  view: View;
  onView: (v: View) => void;
}

/** Search, a date filter, and (on tablets and computers) the Cards / List switch */
export default function ListTools({ query, onQuery, placeholder, range, onRange, custom, onCustom, view, onView }: ListToolsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative flex-1 min-w-[200px] sm:max-w-[340px]">
        <span className="sr-only">Search</span>
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-muted pointer-events-none" aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={placeholder} className={`${box} w-full pl-10`} />
      </label>
      <label>
        <span className="sr-only">Dates</span>
        <select value={range} onChange={(e) => onRange(e.target.value as DateRange)} className={`${box} font-semibold`}>
          {DATE_RANGES.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      {range === "custom" && (
        <span className="flex items-center gap-2 text-sm text-muted">
          <label>
            <span className="sr-only">From</span>
            <input type="date" value={custom.from ?? ""} max={custom.to} onChange={(e) => onCustom({ ...custom, from: e.target.value })} className={box} />
          </label>
          to
          <label>
            <span className="sr-only">To</span>
            <input type="date" value={custom.to ?? ""} min={custom.from} onChange={(e) => onCustom({ ...custom, to: e.target.value })} className={box} />
          </label>
        </span>
      )}
      <div role="group" aria-label="Show as" className="hidden md:flex ml-auto rounded-[10px] border border-input overflow-hidden">
        {(["cards", "list"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => onView(v)}
            className={`h-11 px-3.5 inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer ${view === v ? "bg-navy text-white" : "bg-white text-ink hover:bg-line-soft"}`}
          >
            {v === "cards" ? <LayoutGrid className="w-4 h-4" aria-hidden="true" /> : <List className="w-4 h-4" aria-hidden="true" />}
            {v === "cards" ? "Cards" : "List"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Small step dots for a list row: filled up to where it is, with the current step's name under them */
export function StepDots({ steps }: { steps: { label: string; done: boolean }[] }) {
  const at = [...steps].reverse().find((s) => s.done) ?? steps[0];
  const finished = steps.every((s) => s.done);
  return (
    <div>
      <div className="flex items-center" aria-hidden="true">
        {steps.map((s, i) => (
          <span key={s.label} className="flex items-center">
            {i > 0 && <span className={`w-3.5 h-[2px] ${s.done ? "bg-success" : "bg-line"}`} />}
            <span className={`w-2.5 h-2.5 rounded-full border-[1.5px] ${s.done ? "bg-success border-success" : "bg-white border-input"}`} />
          </span>
        ))}
      </div>
      <span className={`block mt-1 text-[13px] font-semibold whitespace-nowrap ${finished ? "text-success" : "text-ink"}`}>{at.label}</span>
    </div>
  );
}
