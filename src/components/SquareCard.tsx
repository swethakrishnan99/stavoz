import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { CheckCircle2, Link2, Unlink } from "lucide-react";
import Button from "./Button";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { SQUARE_RESULTS, squareConnectUrl, squareDisconnect, squareStatus, type SquareStatus } from "../lib/squareApi";
import ProNotice from "./ProNotice";
import { usePlan } from "../state/planContext";
import { cardFrame, useAppRow } from "../lib/appRow";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Settings → Connected apps: connect the business's Square account so sales take stock out by themselves */
export default function SquareCard() {
  const { pro } = usePlan();
  const { cloud, can } = useInventory();
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<SquareStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [result] = useState(() => SQUARE_RESULTS[params.get("square") ?? ""]);
  const businessId = cloud.businessId;
  const manage = can("manageBusiness");

  // Coming back from Square's page: show the result once, and tidy the address
  useEffect(() => {
    if (params.has("square")) setParams((p) => (p.delete("square"), p), { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    if (!businessId) return;
    let live = true;
    auth
      .accessToken()
      .then((token) => (token ? squareStatus(businessId, token) : { configured: false }))
      .then((s) => live && setState(s))
      .catch(() => live && setState({ configured: false }));
    return () => {
      live = false;
    };
  }, [businessId, auth]);

  async function act(fn: (businessId: string, token: string) => Promise<void>) {
    setBusy(true);
    setError("");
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

  const connect = () => act(async (b, t) => window.location.assign(await squareConnectUrl(b, t)));
  const disconnect = () =>
    act(async (b, t) => {
      await squareDisconnect(b, t);
      setState({ configured: true, connected: false });
      setConfirming(false);
    });

  const inRow = useAppRow(!businessId ? { label: "Not connected", tone: "off", attention: !!result } : !state ? null : state.connected ? { label: "Connected", tone: "on", summary: `${state.merchantName || "Square"} · till sales take stock out`, attention: !!result } : { label: "Not connected", tone: "off", attention: !!result });

  return (
    <section aria-labelledby={inRow ? undefined : "square-h"} className={cardFrame(inRow)}>
      {!inRow && (
        <div className="box-head">
          <h2 id="square-h" className="text-lg font-bold">
            Square
          </h2>
          <p className="text-[13px] text-muted mt-0.5">Sales on your Square till take stock out automatically.</p>
        </div>
      )}
      <ProNotice className="mb-4" what="Square till sales take stock out by themselves." />

      {result && (
        <p role="status" className={`mb-4 px-4 py-3 rounded-xl text-sm font-semibold ${result.ok ? "bg-success-100 text-success" : "bg-danger-100 text-danger"}`}>
          {result.text}
        </p>
      )}

      {!businessId ? (
        <p className="text-sm text-muted">Sign in and save your business to the cloud first (Account tab, Account and sync). Then you can connect Square here.</p>
      ) : !state ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : !state.configured ? (
        <p className="text-sm text-muted">Square isn't switched on for this site yet.</p>
      ) : state.connected ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2.5 text-[15px]">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Connected to <strong>{state.merchantName || "your Square account"}</strong>
              {state.connectedAt && <span className="text-muted"> · since {when(state.connectedAt)}</span>}
              {state.lastSaleAt && <span className="block text-sm text-muted">Last sale recorded {when(state.lastSaleAt)}</span>}
            </span>
          </p>
          {!!state.unmatched?.length && (
            <div className="rounded-xl bg-warning-100 border border-warning-border p-4 text-sm">
              <p className="font-semibold text-warning">Sold in Square but not found in Stavoz</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {state.unmatched.map((u) => (
                  <li key={u.name} className="px-2.5 py-1 rounded-full bg-white border border-warning-border">
                    {u.name}
                    {u.sku && <span className="text-muted"> · {u.sku}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted">Give the item in Square the same SKU as the product in Stavoz, or the same name, and its next sales will count.</p>
            </div>
          )}
          {manage &&
            (confirming ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm">Stop taking Square sales out of stock?</span>
                <Button className="px-4 text-sm" onClick={() => setConfirming(false)}>
                  Keep connected
                </Button>
                <Button variant="primary" className="px-4 text-sm" disabled={busy} onClick={disconnect}>
                  Disconnect
                </Button>
              </div>
            ) : (
              <div>
                <Button className="px-4 text-sm" onClick={() => setConfirming(true)}>
                  <Unlink className="w-4 h-4" />
                  Disconnect Square
                </Button>
              </div>
            ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="list-disc pl-5 text-sm text-muted flex flex-col gap-1">
            <li>Each completed sale on your Square till takes the items sold out of stock, as "Sold".</li>
            <li>Items are matched by SKU: give each Square item the same SKU as in Stavoz (like BKD-0009), or the same name.</li>
            <li>Stavoz only reads your Square sales and items. It can't change anything in Square.</li>
          </ul>
          {manage ? (
            <div>
              <Button variant="primary" className="px-[18px]" disabled={busy || !pro} onClick={connect}>
                <Link2 className="w-[18px] h-[18px]" />
                {busy ? "Opening Square…" : "Connect Square"}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">Ask an owner or manager to connect Square.</p>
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
