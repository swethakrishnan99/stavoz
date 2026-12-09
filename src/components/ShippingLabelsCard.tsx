import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ExternalLink, Link2, Plus, Trash2, Unlink } from "lucide-react";
import Button from "./Button";
import AddressFields from "./AddressFields";
import ProNotice from "./ProNotice";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { usePlan } from "../state/planContext";
import { cardFrame, useAppRow } from "../lib/appRow";
import { addressGaps, connectEasyPost, disconnectEasyPost, shippingStatus, STARTER_BOXES, type ShippingStatus } from "../lib/shippingApi";
import { money } from "../lib/sampleData";
import { todayISO } from "../lib/dates";
import type { Address, Box } from "../types";

const input = "h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal text-ink outline-none focus:border-ink";

/** Settings → Connected apps: connect EasyPost, and say where parcels leave from and in which boxes */
export default function ShippingLabelsCard() {
  const { pro } = usePlan();
  const { cloud, can, business, setBusiness, sales } = useInventory();
  const auth = useAuth();
  const [state, setState] = useState<(ShippingStatus & { unavailable?: boolean }) | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [from, setFrom] = useState<Address>(() => business.shipFrom ?? { name: business.name, street1: "", city: "", state: "ON", zip: "", country: "CA", ...(business.phone && { phone: business.phone }) });
  const [fromSaved, setFromSaved] = useState(false);
  const [newBox, setNewBox] = useState<Box>({ name: "", length: 0, width: 0, height: 0 });
  const businessId = cloud.businessId;
  const manage = can("manageBusiness");
  const boxes = business.boxes ?? STARTER_BOXES;

  useEffect(() => {
    if (!businessId) return;
    let live = true;
    auth
      .accessToken()
      .then((token) => (token ? shippingStatus(businessId, token) : { connected: false }))
      .then((s) => live && setState(s))
      .catch(() => live && setState({ connected: false, unavailable: true }));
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

  const connect = (e: FormEvent) => {
    e.preventDefault();
    void act(async (b, t) => {
      setState(await connectEasyPost(b, key, t));
      setKey("");
    });
  };
  const disconnect = () =>
    act(async (b, t) => {
      setState(await disconnectEasyPost(b, t));
      setConfirming(false);
    });

  // This month's labels, from the orders (voided ones don't count)
  const month = todayISO().slice(0, 7);
  const thisMonth = sales.filter((o) => o.label && !o.label.voided && !o.label.test && o.label.at.startsWith(month));
  const spent = thisMonth.reduce((n, o) => n + (o.label?.cost ?? 0), 0);
  const fromGaps = addressGaps(business.shipFrom);

  function addBox(e: FormEvent) {
    e.preventDefault();
    const name = newBox.name.trim();
    if (!name || !(newBox.length > 0 && newBox.width > 0 && newBox.height > 0)) return;
    setBusiness({ ...business, boxes: [...boxes.filter((b) => b.name !== name), { name, length: newBox.length, width: newBox.width, height: newBox.height }] });
    setNewBox({ name: "", length: 0, width: 0, height: 0 });
  }

  const inRow = useAppRow(!businessId || state?.unavailable
      ? { label: "Not connected", tone: "off" }
      : !state
        ? null
        : state.connected
          ? { label: state.mode === "test" ? "Test key" : "Connected", tone: state.mode === "test" ? "warn" : "on", summary: `EasyPost${state.mode === "test" ? " · test key, sample labels only" : ""}${business.shipFrom?.city ? ` · ships from ${business.shipFrom.city}` : ""}` }
          : { label: "Not connected", tone: "off" });

  return (
    <section aria-labelledby={inRow ? undefined : "labels-h"} className={cardFrame(inRow)}>
      {!inRow && (
        <div className="box-head">
          <h2 id="labels-h" className="text-lg font-bold">
            Shipping labels
          </h2>
          <p className="text-[13px] text-muted mt-0.5">Compare carriers and print labels right from the order, through your EasyPost account.</p>
        </div>
      )}
      <ProNotice className="mb-4" what="Buying shipping labels from your orders." />

      {!businessId ? (
        <p className="text-sm text-muted">Sign in and save your business to the cloud first (Account tab, Account and sync). Then you can connect EasyPost here.</p>
      ) : !state ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : state.unavailable ? (
        <p className="text-sm text-muted">Shipping labels aren't available here.</p>
      ) : state.connected ? (
        <div className="flex flex-col gap-5">
          <p className="flex items-start gap-2.5 text-[15px]">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Connected to <strong>EasyPost</strong>
              {state.mode === "test" ? (
                <span className="block text-sm text-warning font-semibold">Test key: labels are free samples that can't be shipped. Connect your production key to buy real ones.</span>
              ) : (
                <span className="block text-sm text-muted">
                  {thisMonth.length} {thisMonth.length === 1 ? "label" : "labels"} this month · {money(spent)}
                </span>
              )}
            </span>
          </p>

          <form
            className="flex flex-col gap-3 pt-4 border-t border-line-soft"
            onSubmit={(e) => {
              e.preventDefault();
              setBusiness({ ...business, shipFrom: from });
              setFromSaved(true);
            }}
          >
            <div>
              <h3 className="text-sm font-semibold">Ship from</h3>
              <p className="text-[13px] text-muted">Where parcels leave from. It's the return address on your labels.</p>
            </div>
            <AddressFields value={from} onChange={(a) => (setFrom(a), setFromSaved(false))} idPrefix="ship-from" company />
            <div className="flex items-center gap-3">
              <Button type="submit" variant="primary" disabled={!manage}>
                Save address
              </Button>
              {fromSaved && <span className="text-sm font-semibold text-success">Saved</span>}
              {!fromSaved && fromGaps.length > 0 && <span className="text-sm text-warning font-semibold">Needs a {fromGaps.join(", ")} before you can buy labels</span>}
            </div>
          </form>

          <div className="flex flex-col gap-3 pt-4 border-t border-line-soft">
            <div>
              <h3 className="text-sm font-semibold">Boxes</h3>
              <p className="text-[13px] text-muted">The sizes you pack in, in centimetres. Pick one when you buy a label.</p>
            </div>
            <ul className="flex flex-col">
              {boxes.map((b) => (
                <li key={b.name} className="flex items-center gap-3 py-2 border-t border-line-soft first:border-t-0 text-[15px]">
                  <span className="flex-1">
                    {b.name}{" "}
                    <span className="text-[13px] text-muted">
                      · {b.length} × {b.width} × {b.height} cm
                    </span>
                  </span>
                  {manage && (
                    <button type="button" onClick={() => setBusiness({ ...business, boxes: boxes.filter((x) => x.name !== b.name) })} className="text-muted hover:text-danger cursor-pointer" aria-label={`Remove ${b.name}`}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {manage && (
              <form onSubmit={addBox} className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-[13px] font-semibold flex-1 min-w-[140px]">
                  Box name
                  <input value={newBox.name} onChange={(e) => setNewBox({ ...newBox, name: e.target.value })} placeholder="Shrimp box" className={input} />
                </label>
                {(["length", "width", "height"] as const).map((k) => (
                  <label key={k} className="flex flex-col gap-1 text-[13px] font-semibold w-[76px]">
                    {k === "length" ? "Length" : k === "width" ? "Width" : "Height"}
                    <input type="number" min="0" step="0.1" value={newBox[k] || ""} onChange={(e) => setNewBox({ ...newBox, [k]: Number(e.target.value) })} className={input} />
                  </label>
                ))}
                <Button type="submit">
                  <Plus className="w-4 h-4" /> Add box
                </Button>
              </form>
            )}
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-semibold pt-4 border-t border-line-soft">
            Label paper
            <select
              value={business.labelPaper ?? "4x6"}
              disabled={!manage}
              onChange={(e) => setBusiness({ ...business, labelPaper: e.target.value as "4x6" | "letter" })}
              className={`${input} sm:max-w-[320px]`}
            >
              <option value="4x6">4 × 6 in (label printer)</option>
              <option value="letter">Letter paper (regular printer)</option>
            </select>
          </label>

          {manage &&
            (confirming ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm">Stop buying labels from Stavoz? Labels already bought stay on their orders.</span>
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
                  Disconnect EasyPost
                </Button>
              </div>
            ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ol className="list-decimal pl-5 text-sm flex flex-col gap-1.5">
            <li>
              Make a free account at{" "}
              <a href="https://www.easypost.com/signup" target="_blank" rel="noreferrer" className="font-semibold text-navy-700 underline underline-offset-2">
                easypost.com <ExternalLink className="inline w-3.5 h-3.5" aria-hidden="true" />
              </a>{" "}
              and add a payment method there. Labels are paid by your EasyPost account, never through Stavoz.
            </li>
            <li>In EasyPost, open Account settings, then API Keys, and copy your production key (it starts with EZAK). To try it out first, copy the test key (EZTK): its labels are free samples.</li>
            <li>Paste it here. It's kept on Stavoz's server and never shown again.</li>
          </ol>
          {manage ? (
            <form onSubmit={connect} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold flex-1 min-w-[220px]">
                EasyPost API key
                <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} placeholder="EZAK…" className={input} />
              </label>
              <Button type="submit" variant="primary" className="px-[18px]" disabled={busy || !pro || !key.trim()}>
                <Link2 className="w-[18px] h-[18px]" />
                {busy ? "Checking…" : "Connect EasyPost"}
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted">Ask an owner or manager to connect EasyPost.</p>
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
