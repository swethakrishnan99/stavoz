import { CircleAlert } from "lucide-react";
import CountUp from "./CountUp";

// One number box for every page: label, big number, a short note.
// Colour goes on the number only: amber or coral when something needs attention.
const TONES = {
  warning: "text-warning",
  danger: "text-danger",
} as const;

interface StatCardProps {
  label: string;
  value: string | number;
  note: string;
  tone?: keyof typeof TONES;
  onClick?: () => void;
  delay?: number; // seconds, for the entrance animation
}

export default function StatCard({ label, value, note, tone, onClick, delay }: StatCardProps) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={delay === undefined ? undefined : { animationDelay: `${delay}s` }}
      className={`${delay === undefined ? "" : "dash-rise"} dash-lift text-left min-w-0 bg-card border border-line rounded-[18px] p-4 sm:p-5 ${
        onClick ? "cursor-pointer hover:border-line" : ""
      }`}
    >
      <div className="text-sm text-muted">{label}</div>
      <div className={`font-display text-[22px] sm:text-[32px] font-bold mt-1.5 leading-tight ${tone ? TONES[tone] : ""}`}>
        <CountUp value={value} />
      </div>
      <div className="text-xs sm:text-[13px] text-muted mt-1">{note}</div>
    </Tag>
  );
}

/** The red "N items are out of stock" bar at the top of Dashboard and Reports */
export function OutOfStockAlert({ count, onSee }: { count: number; onSee: () => void }) {
  if (count === 0) return null;
  return (
    <p className="flex items-center gap-3 px-4 py-3 rounded-xl bg-danger-100 border border-danger-border text-danger text-[15px] font-semibold">
      <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
      {count === 1 ? "1 item is out of stock." : `${count} items are out of stock.`}
      <button type="button" onClick={onSee} className="ml-auto text-sm underline underline-offset-2 whitespace-nowrap cursor-pointer">
        See reorder list
      </button>
    </p>
  );
}
