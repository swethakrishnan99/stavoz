import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { AlertTriangle, CheckCircle2, Link2, Loader2, RefreshCw, Unlink } from "lucide-react";
import Button from "./Button";
import { isEmbedded } from "../lib/embedded";
import { useConnectResult } from "../lib/connectResult";
import ShopifyImport from "./ShopifyImport";
import ShopifyLocation from "./ShopifyLocation";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import ShopifyActivity from "./ShopifyActivity";
import { embeddedLinkCode, shopifyLink, SHOPIFY_RESULTS, shopifyInstalled, shouldRetryLaunch, takeShopifyLaunch, shopifyConnectUrl, shopifyDisconnect, shopifyPush, shopifyStatus, type ShopifyStatus } from "../lib/shopifyApi";
import ProNotice from "./ProNotice";
import { usePlan } from "../state/planContext";
import { cardFrame, useAppRow } from "../lib/appRow";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Settings → Connected apps: connect a Shopify store. Orders come in to pack; available stock goes out to the store. */
export default function ShopifyCard() {
  const { cloud, can } = useInventory();
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<ShopifyStatus | null>(null);
  const [shop, setShop] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [confirming, setConfirming] = useState(false);
  const fromAddress = useConnectResult("shopify", SHOPIFY_RESULTS);
  // Opened from Shopify (after installing the app, or "Open app" in Shopify); saved on start-up
  const [launch] = useState(takeShopifyLaunch);
  const [launchResult, setLaunchResult] = useState<string | null>(null);
  const result = launchResult ? SHOPIFY_RESULTS[launchResult] : fromAddress;
  const businessId = cloud.businessId;
  const manage = can("manageBusiness");
  const { pro } = usePlan();

  // Coming back from Shopify's page: show the result once, and tidy the address
  useEffect(() => {
    if (params.has("shopify")) setParams((p) => (p.delete("shopify"), p), { replace: true });
  }, [params, setParams]);

  const [launching, setLaunching] = useState(false);
  useEffect(() => {
    if (!businessId) return;
    let live = true;
    auth
      .accessToken()
      .then(async (token) => {
        const s: ShopifyStatus = token ? await shopifyStatus(businessId, token) : { configured: false };
        if (!live) return;
        // Shopify installed the app its own way and opened Stavoz, so no sign-in code reached the server.
        // Finish here: directly for a store in the app's own Shopify organization, or via Shopify's page.
        if (token && launch && manage && s.configured && s.connected === false) {
          setLaunching(true);
          const r = await shopifyInstalled(businessId, launch, token).catch((e: Error) => ({ error: e.message }) as { error: string; url?: string; result?: string });
          if (!live) return;
          setLaunching(false);
          if ("error" in r) setError(r.error);
          else if (r.result === "connected") {
            setLaunchResult("connected");
            setState(await shopifyStatus(businessId, token));
            return;
          } else if (r.result) setLaunchResult(r.result);
          else if (r.url && shouldRetryLaunch()) {
            setLaunching(true);
            window.location.assign(r.url);
            return;
          } else setError("Shopify sent you back without finishing. In your Shopify app's version, check the redirect URL is https://stavoz.app/api/shopify/callback, then connect again.");
        }
        setState(s);
      })
      .catch(() => live && setState({ configured: false }));
    return () => {
      live = false;
    };
  }, [businessId, auth, launch, manage]);

  // On the way to Shopify's page: the button keeps saying so until the browser gets there
  const [leaving, setLeaving] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  // Back from Shopify: bring the card, and what happened, into view
  useEffect(() => {
    if (result && state) cardRef.current?.scrollIntoView?.({ block: "center" });
  }, [result, state]);

  async function act(fn: (businessId: string, token: string) => Promise<void>) {
    setBusy(true);
    setError("");
    setSent("");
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

  const connect = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shop.trim()) return setError("Type your store's address, like maple-bakery.myshopify.com.");
    act(async (b, t) => {
      const url = await shopifyConnectUrl(b, shop, t);
      setLeaving(true);
      window.location.assign(url);
    });
  };
  const push = () =>
    act(async (b, t) => {
      const r = await shopifyPush(b, t);
      setSent(r.sent ? `Sent ${r.sent} stock ${r.sent === 1 ? "level" : "levels"} to Shopify.` : "Shopify already has the latest stock.");
      setState((s) => (s ? { ...s, matched: r.matched, lastPushAt: new Date().toISOString() } : s));
    });
  const [code, setCode] = useState("");
  const [linkCode, setLinkCode] = useState("");
  const link = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    act(async (b, t) => {
      const r = await shopifyLink(b, code, t);
      setCode("");
      setSent(`Linked: ${r.shop} now follows this business.`);
      setState(await shopifyStatus(b, t));
    });
  };
  const getLinkCode = () =>
    act(async (_b, t) => {
      setLinkCode(await embeddedLinkCode(t));
    });
  const disconnect = () =>
    act(async (b, t) => {
      await shopifyDisconnect(b, t);
      setState({ configured: true, connected: false });
      setConfirming(false);
    });

  const inRow = useAppRow(!businessId
      ? { label: "Not connected", tone: "off", attention: !!result }
      : !state
        ? null
        : state.connected
          ? state.ordersRefused
            ? { label: "Orders blocked", tone: "warn", summary: `${state.shopName || state.shop} · Shopify isn't sending orders`, attention: true }
            : state.missingAccess?.length
              ? { label: "Needs approval", tone: "warn", summary: `${state.shopName || state.shop} · approve Stavoz's new access`, attention: true }
              : { label: "Connected", tone: "on", summary: `${state.shopName || state.shop} · orders come in`, attention: !!result || launching }
          : { label: "Not connected", tone: "off", attention: !!result || !!launch });

  return (
    <section ref={cardRef} aria-labelledby={inRow ? undefined : "shopify-h"} className={cardFrame(inRow)}>
      {!inRow && (
        <div className="box-head">
          <h2 id="shopify-h" className="text-lg font-bold">
            Shopify
          </h2>
          <p className="text-[13px] text-muted mt-0.5">Web orders come in to pack, and your store shows what you really have.</p>
        </div>
      )}
      {businessId && state?.configured && (
        <ProNotice
          className="mb-4"
          what={state.connected ? "new orders and stock are paused on Free. Importing products still works." : "new orders come in by themselves and your store's stock follows Stavoz. Importing products works on Free."}
        />
      )}

      {result && (
        <p role="status" className={`mb-4 px-4 py-3 rounded-xl text-sm font-semibold ${result.ok ? "bg-success-100 text-success" : "bg-danger-100 text-danger"}`}>
          {result.text}
        </p>
      )}

      {!businessId ? (
        <p className="text-sm text-muted">Sign in and save your business to the cloud first (Account tab, Account and sync). Then you can connect Shopify here.</p>
      ) : !state || launching ? (
        <p className="text-sm text-muted">{launching ? "Finishing the Shopify connection…" : "Checking…"}</p>
      ) : !state.configured ? (
        <p className="text-sm text-muted">Shopify isn't switched on for this site yet.</p>
      ) : state.connected ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2.5 text-[15px]">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Connected to <strong>{state.shopName || state.shop}</strong>
              {state.connectedAt && <span className="text-muted"> · since {when(state.connectedAt)}</span>}
              <span className="block text-sm text-muted">
                {state.matched ?? 0} Shopify {state.matched === 1 ? "item follows" : "items follow"} Stavoz stock
                {state.lastPushAt && ` · last sent ${when(state.lastPushAt)}`}
                {state.lastOrderAt && ` · last order ${when(state.lastOrderAt)}`}
              </span>
            </span>
          </p>
          {!!state.missingAccess?.length && !isEmbedded() && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-warning-100 border border-warning-border p-4 text-sm">
              <AlertTriangle className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-warning">Approve Stavoz's new access in Shopify</p>
                <p className="mt-1">
                  Stavoz now {state.missingAccess.includes("write_returns") ? "shows return requests and lets you approve or decline them" : state.missingAccess.includes("write_fulfillments") ? "marks orders delivered in Shopify" : "does more with your store"}, and your store hasn't approved that yet. Click
                  Disconnect Shopify, then Connect Shopify again and approve. Your orders and settings stay as they are.
                </p>
              </div>
            </div>
          )}
          {state.ordersRefused && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-warning-100 border border-warning-border p-4 text-sm">
              <AlertTriangle className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-warning">Orders aren't coming in from Shopify yet</p>
                <p className="mt-1">
                  Shopify hasn't let Stavoz see order details (names and addresses for the packing slip), so new orders won't appear in Orders. Stock still goes to Shopify. Stavoz asks again each time you
                  open this page.{" "}
                  <Link to="/help#shopify-orders" className="font-semibold text-navy-700 underline underline-offset-2">
                    What to do
                  </Link>
                </p>
              </div>
            </div>
          )}
          {!!state.unmatched?.length && (
            <div className="rounded-xl bg-warning-100 border border-warning-border p-4 text-sm">
              <p className="font-semibold text-warning">Ordered in Shopify but not found in Stavoz</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {state.unmatched.map((u) => (
                  <li key={u.name} className="px-2.5 py-1 rounded-full bg-white border border-warning-border">
                    {u.name}
                    {u.sku && <span className="text-muted"> · {u.sku}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted">Give the item in Shopify the same SKU as the product in Stavoz (like BKD-0009), or use Import products below, and its stock and orders will follow.</p>
            </div>
          )}
          {businessId && <ShopifyLocation businessId={businessId} manage={manage} onChanged={setSent} />}
          {manage && businessId && <ShopifyImport businessId={businessId} />}
          {sent && (
            <p role="status" className="text-sm font-semibold text-success">
              {sent}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button className="px-4 text-sm" disabled={busy || !pro} onClick={push}>
              <RefreshCw className="w-4 h-4" />
              {busy ? "Sending…" : "Send stock now"}
            </Button>
            {manage &&
              !isEmbedded() &&
              (confirming ? (
                <>
                  <span className="text-sm">Stop syncing with Shopify?</span>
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
                  Disconnect Shopify
                </Button>
              ))}
          </div>
          {businessId && <ShopifyActivity businessId={businessId} />}
          {confirming && <p className="text-[13px] text-muted">To remove Stavoz from the store completely, also uninstall it in Shopify (Settings → Apps).</p>}
          {isEmbedded() && <p className="text-[13px] text-muted">This is the store you're in. To stop using Stavoz with it, uninstall Stavoz in Shopify (Settings → Apps).</p>}
          {isEmbedded() && manage && (
            <div className="rounded-xl border border-line p-4 flex flex-col gap-2 text-sm">
              <p className="font-semibold">Already use Stavoz at stavoz.app?</p>
              <p className="text-muted">
                Move this store to that business: get a code here, then type it at stavoz.app in Settings → Connected apps → Shopify. What's in this store's Stavoz now is replaced by that business.
              </p>
              {linkCode ? (
                <p role="status">
                  Your code: <strong className="font-mono text-lg tracking-widest">{linkCode}</strong> · lasts 15 minutes
                </p>
              ) : (
                <Button className="self-start px-4 text-sm" disabled={busy} onClick={getLinkCode}>
                  Get a code
                </Button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="list-disc pl-5 text-sm text-muted flex flex-col gap-1">
            <li>New Shopify orders appear in Orders, ready to pack. Their stock is held so nobody else gets it.</li>
            <li>Your Shopify store shows what's available in Stavoz. It updates by itself a few seconds after stock changes here.</li>
            <li>Once connected, import your Shopify products in one go. Products you already have here are matched by SKU or barcode.</li>
          </ul>
          {manage && state.installUrl ? (
            <div className="flex flex-col gap-2">
              <a href={state.installUrl} target="_blank" rel="noreferrer" className="self-start inline-flex items-center gap-2 h-11 px-[18px] rounded-[10px] bg-accent text-white font-semibold">
                <Link2 className="w-[18px] h-[18px]" aria-hidden="true" />
                Install Stavoz from the Shopify App Store
              </a>
              <p className="text-[13px] text-muted">Install it on your store, then open Stavoz from your Shopify admin (Apps → Stavoz). To use this business there, link the store with the code Stavoz shows you in Shopify.</p>
            </div>
          ) : manage ? (
            <form onSubmit={connect} className="flex flex-wrap items-end gap-3" noValidate>
              <label className="flex flex-col gap-2 text-sm font-semibold flex-[1_1_240px]">
                Store address
                <input
                  value={shop}
                  onChange={(e) => setShop(e.target.value)}
                  placeholder="maple-bakery.myshopify.com"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
                />
              </label>
              <Button type="submit" variant="primary" className="px-[18px]" disabled={busy || leaving || !pro}>
                {busy || leaving ? <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" /> : <Link2 className="w-[18px] h-[18px]" />}
                {busy || leaving ? "Opening Shopify…" : "Connect Shopify"}
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted">Ask an owner or manager to connect Shopify.</p>
          )}
          {manage && (
            <form onSubmit={link} className="flex flex-wrap items-end gap-3 pt-2 border-t border-line-soft" noValidate>
              <label className="flex flex-col gap-2 text-sm font-semibold flex-[1_1_200px]">
                Installed Stavoz from Shopify already? Code from Stavoz in Shopify (Settings → Shopify)
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="ABCD2345"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-mono font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
                />
              </label>
              <Button type="submit" className="px-4" disabled={busy || !code.trim()}>
                Link store
              </Button>
            </form>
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
