// What Orders and Deliveries share: a date filter, search, and the Cards / List switch.
import { useState, useSyncExternalStore } from "react";
import { addDays, todayISO } from "./dates";

export type DateRange = "any" | "today" | "7" | "30" | "month" | "lastMonth" | "custom";

export const DATE_RANGES: { key: DateRange; label: string }[] = [
  { key: "any", label: "Any time" },
  { key: "today", label: "Today" },
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "custom", label: "Pick dates" },
];

/** First and last day (YYYY-MM-DD, both included) for a range; null ends mean no limit */
export function rangeDays(range: DateRange, today = todayISO(), custom: { from?: string; to?: string } = {}): { from: string | null; to: string | null } {
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "7":
      return { from: addDays(today, -6), to: today };
    case "30":
      return { from: addDays(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "lastMonth": {
      const lastDay = addDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
    case "custom":
      return { from: custom.from || null, to: custom.to || null };
    default:
      return { from: null, to: null };
  }
}

/** Whether a date or timestamp falls in the range */
export function inRange(stamp: string | undefined, r: { from: string | null; to: string | null }): boolean {
  if (!r.from && !r.to) return true;
  if (!stamp) return false;
  const day = stamp.slice(0, 10);
  return (!r.from || day >= r.from) && (!r.to || day <= r.to);
}

/** Every word typed appears somewhere in the record's text (any order, any case) */
export function matches(query: string, ...fields: (string | number | undefined | null)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fields.filter((f) => f !== undefined && f !== null).join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export type View = "cards" | "list";

const WIDE = "(min-width: 768px)";
const wide = () => typeof window !== "undefined" && !!window.matchMedia?.(WIDE).matches;
function onResize(changed: () => void) {
  const m = typeof window !== "undefined" ? window.matchMedia?.(WIDE) : undefined;
  m?.addEventListener?.("change", changed);
  return () => m?.removeEventListener?.("change", changed);
}

function stored(key: string): View | null {
  try {
    const v = localStorage.getItem(key);
    return v === "cards" || v === "list" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Cards or List. Phones always get Cards (there's no switch there). Tablets and computers open in List,
 * or in whatever was picked last on this device.
 */
export function useView(page: "orders" | "deliveries"): [View, (v: View) => void] {
  const key = `stavoz.view.${page}`;
  const [picked, setPicked] = useState<View>(() => stored(key) ?? "list");
  const choose = (v: View) => {
    setPicked(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      // private mode: it still switches for now
    }
  };
  const isWide = useSyncExternalStore(onResize, wide, () => true);
  return [isWide ? picked : "cards", choose];
}
