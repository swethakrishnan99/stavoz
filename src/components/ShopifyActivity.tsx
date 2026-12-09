import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronDown } from "lucide-react";
import Button from "./Button";
import { shopifyLog, type ShopifyLogEntry } from "../lib/shopifyApi";
import { useAuth } from "../state/authContext";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Settings → Connected apps → Shopify: what Stavoz told Shopify and what Shopify sent in, last 30 days,
 * with Shopify's answer to each. For checking everything while testing, and for finding what went wrong.
 */
export default function ShopifyActivity({ businessId }: { businessId: string }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState(false);
  const [entries, setEntries] = useState<ShopifyLogEntry[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(onlyProblems = problems) {
    setBusy(true);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token) throw new Error("Sign in to see the activity.");
      const r = await shopifyLog(businessId, token, onlyProblems);
      setEntries(r.entries);
      setMissing(!!r.missing);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open && !entries) void load();
        }}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold cursor-pointer"
      >
        Activity with Shopify
        <span className="flex items-center gap-2 font-normal text-muted">
          last 30 days
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div className="border-t border-line-soft px-4 pb-4 pt-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={problems}
                onChange={(e) => {
                  setProblems(e.target.checked);
                  void load(e.target.checked);
                }}
                className="w-[18px] h-[18px] accent-navy"
              />
              Only problems
            </label>
            <Button className="text-sm px-3 min-h-10 ml-auto" disabled={busy} onClick={() => load()}>
              {busy ? "Loading…" : "Refresh"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
          {missing && <p className="text-sm text-muted">The activity record isn't set up on the server yet: run the newest part of supabase/setup.sql (Shopify activity) in Supabase.</p>}
          {entries && !missing && entries.length === 0 && <p className="text-sm text-muted">{problems ? "No problems in the last 30 days." : "Nothing yet. Orders and updates show up here as they happen."}</p>}
          {entries && entries.length > 0 && (
            <ul className="flex flex-col divide-y divide-line-soft text-sm" aria-label="Activity with Shopify">
              {entries.map((e, i) => (
                <li key={`${e.at}-${i}`} className="py-2.5 flex gap-3">
                  <span
                    className={`mt-0.5 w-6 h-6 shrink-0 rounded-full grid place-items-center ${e.ok ? "bg-success-100 text-success" : "bg-warning-100 text-warning"}`}
                    title={e.direction === "out" ? "Stavoz → Shopify" : "Shopify → Stavoz"}
                  >
                    {e.direction === "out" ? <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /> : <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block">
                      <span className="sr-only">{e.direction === "out" ? "Stavoz told Shopify: " : "Shopify told Stavoz: "}</span>
                      {e.order_name && <span className="font-semibold">Order {e.order_name} · </span>}
                      {e.what}
                    </span>
                    {e.answer && <span className={`block text-[13px] ${e.ok ? "text-muted" : "text-warning font-semibold"}`}>{e.answer}</span>}
                  </span>
                  <span className="shrink-0 text-[13px] text-muted whitespace-nowrap">{when(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12px] text-muted">↗ Stavoz told Shopify · ↙ Shopify told Stavoz. Order numbers and steps only, no customer details.</p>
        </div>
      )}
    </div>
  );
}
