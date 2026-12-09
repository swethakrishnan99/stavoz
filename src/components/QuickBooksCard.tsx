import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { CheckCircle2, Link2, Loader2, RefreshCw, Settings2, Unlink } from "lucide-react";
import Button from "./Button";
import { useConnectResult } from "../lib/connectResult";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import ProNotice from "./ProNotice";
import { usePlan } from "../state/planContext";
import { cardFrame, useAppRow } from "../lib/appRow";
import {
  QUICKBOOKS_RESULTS,
  quickbooksConnectUrl,
  quickbooksDisconnect,
  quickbooksOptions,
  quickbooksSaveSettings,
  quickbooksStatus,
  quickbooksSync,
  type Channel,
  type QuickBooksOptions,
  type QuickBooksSettings,
  type QuickBooksStatus,
} from "../lib/quickbooksApi";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Orders come into Stavoz from these; Square till sales are only stock movements, so they aren't listed */
const CHANNELS: { id: Channel; label: string }[] = [
  { id: "Manual", label: "Orders entered in Stavoz" },
  { id: "Shopify", label: "Shopify orders" },
  { id: "WooCommerce", label: "WooCommerce orders" },
  { id: "Etsy", label: "Etsy orders" },
];

const select = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink";

/** Settings → Connected apps: received deliveries go to QuickBooks as bills, finished orders as sales receipts, returns as refunds */
export default function QuickBooksCard() {
  const { cloud, can } = useInventory();
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const result = useConnectResult("quickbooks", QUICKBOOKS_RESULTS);
  const [state, setState] = useState<QuickBooksStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState<QuickBooksSettings | null>(null);
  const [options, setOptions] = useState<QuickBooksOptions | null>(null);
  const businessId = cloud.businessId;
  const manage = can("manageBusiness");
  const { pro } = usePlan();

  useEffect(() => {
    if (params.has("quickbooks")) setParams((p) => (p.delete("quickbooks"), p), { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    if (!businessId) return;
    let live = true;
    auth
      .accessToken()
      .then(async (token) => {
        const s: QuickBooksStatus = token ? await quickbooksStatus(businessId, token) : { configured: false };
        if (live) setState(s);
      })
      .catch(() => live && setState({ configured: false }));
    return () => {
      live = false;
    };
  }, [businessId, auth]);

  // On the way to QuickBooks' page: the button keeps saying so until the browser gets there
  const [leaving, setLeaving] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  // Back from QuickBooks: bring the card, and what happened, into view
  useEffect(() => {
    if (result && state) cardRef.current?.scrollIntoView?.({ block: "center" });
  }, [result, state]);

  async function act(fn: (businessId: string, token: string) => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const token = await auth.accessToken();
      if (!token || !businessId) throw new Error("Sign in again to continue.");
      await fn(businessId, token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const connect = () =>
    act(async (b, t) => {
      const url = await quickbooksConnectUrl(b, t);
      setLeaving(true);
      window.location.assign(url);
    });
  const sync = () =>
    act(async (b, t) => {
      const r = await quickbooksSync(b, t);
      if (r.error) setError(r.error);
      else setNote(r.sent ? `Sent ${plural(r.sent, "document")} to QuickBooks.${r.waiting ? ` ${r.waiting} more go next hour.` : ""}` : r.failed ? "Nothing new went through. See what QuickBooks said below." : "QuickBooks already has everything.");
      setState(await quickbooksStatus(b, t));
    });
  const openSettings = () =>
    act(async (b, t) => {
      setEditing(state!.settings!);
      setOptions(await quickbooksOptions(b, t));
    });
  const saveSettings = () =>
    act(async (b, t) => {
      const settings = await quickbooksSaveSettings(b, editing!, t);
      setEditing(null);
      setNote("Settings saved.");
      setState(await quickbooksStatus(b, t).catch(() => ({ ...state!, settings })));
    });
  const disconnect = () =>
    act(async (b, t) => {
      await quickbooksDisconnect(b, t);
      setState({ configured: true, connected: false });
      setConfirming(false);
    });

  const s = state?.settings;
  const missingAccount = s && ((s.bills && !s.billAccount) || (s.channels.length > 0 && (!s.incomeAccount || !s.refundAccount)));
  const income = options?.accounts.filter((a) => a.type === "Income" || a.type === "Other Income") ?? [];
  const banks = options?.accounts.filter((a) => ["Bank", "Credit Card"].includes(a.type)) ?? [];
  const costs = options?.accounts.filter((a) => ["Other Current Asset", "Cost of Goods Sold", "Expense", "Other Expense"].includes(a.type)) ?? [];

  const inRow = useAppRow(!businessId
      ? { label: "Not connected", tone: "off", attention: !!result }
      : !state
        ? null
        : state.connected
          ? state.lastError
            ? { label: "Needs a look", tone: "warn", summary: `${state.companyName || "QuickBooks"} · something didn't send`, attention: true }
            : { label: state.sandbox ? "Sandbox" : "Connected", tone: state.sandbox ? "warn" : "on", summary: `${state.companyName || "QuickBooks"} · bills and sales go to your books`, attention: !!result }
          : { label: "Not connected", tone: "off", attention: !!result });

  return (
    <section ref={cardRef} aria-labelledby={inRow ? undefined : "quickbooks-h"} className={cardFrame(inRow)}>
      {!inRow && (
        <div className="box-head">
          <h2 id="quickbooks-h" className="text-lg font-bold">
            QuickBooks
          </h2>
          <p className="text-[13px] text-muted mt-0.5">Supplier deliveries become bills and finished orders become sales, without typing them twice.</p>
        </div>
      )}
      {businessId && state?.configured && <ProNotice className="mb-4" what="supplier bills, sales and refunds go to QuickBooks by themselves." />}

      {result && (
        <p role="status" className={`mb-4 px-4 py-3 rounded-xl text-sm font-semibold ${result.ok ? "bg-success-100 text-success" : "bg-danger-100 text-danger"}`}>
          {result.text}
        </p>
      )}

      {!businessId ? (
        <p className="text-sm text-muted">Sign in and save your business to the cloud first (Account tab, Account and sync). Then you can connect QuickBooks here.</p>
      ) : !state ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : !state.configured ? (
        <p className="text-sm text-muted">QuickBooks isn't switched on for this site yet.</p>
      ) : state.connected && s ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2.5 text-[15px]">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Connected to <strong>{state.companyName || "your QuickBooks company"}</strong>
              {state.sandbox && " (test company)"}
              {state.connectedAt && <span className="text-muted"> · since {when(state.connectedAt)}</span>}
              <span className="block text-sm text-muted">
                Sent {plural(state.sent?.bills ?? 0, "bill")}, {plural(state.sent?.sales ?? 0, "sale")} and {plural(state.sent?.refunds ?? 0, "refund")}
                {state.lastSyncAt && ` · last checked ${when(state.lastSyncAt)}`}
                {!!state.waiting && ` · ${state.waiting} waiting`}
              </span>
              <span className="block text-sm text-muted">
                Sending {[s.bills && "received supplier deliveries", s.channels.length > 0 && CHANNELS.filter((c) => s.channels.includes(c.id)).map((c) => c.label[0].toLowerCase() + c.label.slice(1)).join(", ")].filter(Boolean).join(" and ") || "nothing"} from {new Date(`${s.since}T12:00`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}
              </span>
            </span>
          </p>

          {state.lastError && (
            <p role="alert" className="rounded-xl bg-danger-100 px-4 py-3 text-sm font-semibold text-danger">
              {state.lastError} If it keeps happening, disconnect and connect QuickBooks again.
            </p>
          )}
          {missingAccount && !editing && <p className="rounded-xl bg-warning-100 border border-warning-border px-4 py-3 text-sm font-semibold text-warning">Choose which QuickBooks accounts to use (Change settings) before anything can be sent.</p>}
          {!!state.failed?.length && (
            <div className="rounded-xl bg-warning-100 border border-warning-border p-4 text-sm">
              <p className="font-semibold text-warning">QuickBooks turned these down</p>
              <ul className="mt-2 list-disc pl-5 flex flex-col gap-1">
                {state.failed.slice(0, 8).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <p className="mt-2 text-muted">They're tried again every hour, and straight away after you change settings. Outside the US, a tax code is often what's missing.</p>
            </div>
          )}

          {editing && (
            <div className="rounded-xl border border-line p-4 flex flex-col gap-4">
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="font-semibold mb-1">What to send</legend>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editing.bills} onChange={(e) => setEditing({ ...editing, bills: e.target.checked })} />
                  Received supplier deliveries, as bills
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={editing.labels !== false} onChange={(e) => setEditing({ ...editing, labels: e.target.checked })} />
                  Shipping labels bought in Stavoz, as bills from the carrier
                </label>
                {CHANNELS.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input type="checkbox" checked={editing.channels.includes(c.id)} onChange={(e) => setEditing({ ...editing, channels: e.target.checked ? [...editing.channels, c.id] : editing.channels.filter((x) => x !== c.id) })} />
                    {c.label}, as sales receipts
                  </label>
                ))}
                <p className="text-[13px] text-muted">If Shopify or another store already sends its sales to QuickBooks, leave it unticked here so they aren't counted twice.</p>
              </fieldset>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  Start from
                  <input type="date" value={editing.since} onChange={(e) => e.target.value && setEditing({ ...editing, since: e.target.value })} className={select} />
                </label>
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  Supplier bills go to
                  <select value={editing.billAccount ?? ""} onChange={(e) => setEditing({ ...editing, billAccount: e.target.value || undefined })} className={select}>
                    <option value="">Choose an account</option>
                    {costs.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  Sales go to
                  <select value={editing.incomeAccount ?? ""} onChange={(e) => setEditing({ ...editing, incomeAccount: e.target.value || undefined })} className={select}>
                    <option value="">Choose an account</option>
                    {income.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  Shipping labels go to
                  <select value={editing.shippingAccount ?? ""} onChange={(e) => setEditing({ ...editing, shippingAccount: e.target.value || undefined })} className={select}>
                    <option value="">Same as supplier bills</option>
                    {costs.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  Refunds are paid from
                  <select value={editing.refundAccount ?? ""} onChange={(e) => setEditing({ ...editing, refundAccount: e.target.value || undefined })} className={select}>
                    <option value="">Choose an account</option>
                    {banks.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!!options?.taxCodes.length && (
                  <>
                    <label className="flex flex-col gap-2 text-sm font-semibold">
                      Tax code on sales
                      <select value={editing.salesTax ?? ""} onChange={(e) => setEditing({ ...editing, salesTax: e.target.value || undefined })} className={select}>
                        <option value="">None</option>
                        {options.taxCodes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-2 text-sm font-semibold">
                      Tax code on supplier bills
                      <select value={editing.purchaseTax ?? ""} onChange={(e) => setEditing({ ...editing, purchaseTax: e.target.value || undefined })} className={select}>
                        <option value="">None</option>
                        {options.taxCodes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                <Button variant="primary" className="px-4 text-sm" disabled={busy} onClick={saveSettings}>
                  Save settings
                </Button>
                <Button className="px-4 text-sm" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {note && (
            <p role="status" className="text-sm font-semibold text-success">
              {note}
            </p>
          )}
          {manage && (
            <div className="flex flex-wrap items-center gap-3">
              <Button className="px-4 text-sm" disabled={busy || !pro} onClick={sync}>
                <RefreshCw className="w-4 h-4" />
                {busy ? "Working…" : "Send now"}
              </Button>
              {!editing && (
                <Button className="px-4 text-sm" disabled={busy} onClick={openSettings}>
                  <Settings2 className="w-4 h-4" />
                  Change settings
                </Button>
              )}
              {confirming ? (
                <>
                  <span className="text-sm">Stop sending to QuickBooks?</span>
                  <Button className="px-4 text-sm" onClick={() => setConfirming(false)}>
                    Keep connected
                  </Button>
                  <Button variant="primary" className="px-4 text-sm" disabled={busy} onClick={disconnect}>
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button className="px-4 text-sm" onClick={() => setConfirming(true)}>
                  <Unlink className="w-4 h-4" />
                  Disconnect QuickBooks
                </Button>
              )}
            </div>
          )}
          {confirming && <p className="text-[13px] text-muted">What's already in QuickBooks stays there.</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="list-disc pl-5 text-sm text-muted flex flex-col gap-1">
            <li>When a supplier delivery is received, it goes to QuickBooks as a bill for what arrived.</li>
            <li>When a customer order ships, it goes as a sales receipt. You choose which channels.</li>
            <li>If items come back after that, a refund receipt goes in for them.</li>
            <li>Only what happens after you connect is sent, unless you choose an earlier start date. Nothing is sent twice.</li>
          </ul>
          {manage ? (
            <div>
              <Button variant="primary" className="px-[18px]" disabled={busy || leaving || !pro} onClick={connect}>
                {busy || leaving ? <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" /> : <Link2 className="w-[18px] h-[18px]" />}
                {busy || leaving ? "Opening QuickBooks…" : "Connect QuickBooks"}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">Ask an owner or manager to connect QuickBooks.</p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
