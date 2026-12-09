import { createContext, useContext, useEffect } from "react";

export type AppKey = "shopify" | "shipping" | "square" | "quickbooks";

/** How a connected app is doing, for its row in Settings → Connected apps while it's closed */
export interface AppReport {
  label: string; // "Connected", "Not connected", "Test key"…
  tone: "on" | "warn" | "off";
  summary?: string; // replaces the app's description, e.g. "Green Water Aquatic · orders come in"
  attention?: boolean; // open this row by itself
}

export const AppRowContext = createContext<{ key: AppKey; report: (r: AppReport) => void } | null>(null);

/** Inside a Connected apps row: the card drops its own frame and title (the row has them) and reports its status */
export function useAppRow(report: AppReport | null): boolean {
  const row = useContext(AppRowContext);
  const send = row?.report;
  const key = report && JSON.stringify(report);
  useEffect(() => {
    if (send && key) send(JSON.parse(key) as AppReport);
  }, [send, key]);
  return !!row;
}

/** The card's frame: a bordered card on its own, nothing inside a row */
export const cardFrame = (inRow: boolean) => (inRow ? "" : "bg-card border border-line rounded-[14px] p-5");
