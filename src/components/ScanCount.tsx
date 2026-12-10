import { useRef, useState } from "react";
import { X, Zap, Check, CameraOff, Volume2, VolumeX, Plus, Undo2 } from "lucide-react";
import AddProduct from "./AddProduct";
import { playScanSound, setSoundOn, soundOn, wakeSound } from "../lib/scanSound";
import type { Product } from "../types";
import ProductTile from "./ProductTile";
import { ModeToggle, StepButton } from "./MovementControls";
import { newOnHand } from "../lib/sampleData";
import { findByCode } from "../lib/inventory";
import { useBarcodeCamera } from "../lib/useBarcodeCamera";
import { useInventory } from "../state/inventoryContext";
import type { FormEvent } from "react";
import type { MovementKind } from "../types";

const MODES: [MovementKind, string][] = [
  ["in", "Stock in"],
  ["out", "Stock out"],
  ["count", "Recount"],
];

const REASON_FOR: Record<MovementKind, string> = { in: "Supplier delivery", out: "Used in production", count: "Stock count correction" };
const MODE_KEY = "stavoz.scanMode";

/** The last kind of change made with the scanner on this device (Stock in, out, or Recount) */
function lastMode(): MovementKind {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === "out" || m === "count" ? m : "in";
  } catch {
    return "in";
  }
}

/** One change saved while the scanner was open */
interface Saved {
  ids: string[];
  productId: string;
  name: string;
  mode: MovementKind;
  qty: number;
  unit: string;
  total: number;
  undone?: boolean;
}

function Corner({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const sides = {
    tl: "top-0 left-0 border-t-4 border-l-4 rounded-tl-[20px]",
    tr: "top-0 right-0 border-t-4 border-r-4 rounded-tr-[20px]",
    bl: "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-[20px]",
    br: "bottom-0 right-0 border-b-4 border-r-4 rounded-br-[20px]",
  };
  return <div className={`absolute w-11 h-11 border-coral ${sides[pos]}`} />;
}

interface ScanCountProps {
  productId: string;
  onClose: () => void;
  onSwitchProduct: (productId: string) => void;
}

export default function ScanCount({ productId, onClose, onSwitchProduct }: ScanCountProps) {
  const { products, recordMovement, undoMovement, addProduct } = useInventory();
  const [mode, setModeState] = useState<MovementKind>(lastMode);
  const [qty, setQty] = useState(1);
  const [sound, setSound] = useState(soundOn);
  const [flash, setFlash] = useState(0); // bumps on each find, to light the frame
  const [missing, setMissing] = useState(""); // a scanned code no product has
  const [adding, setAdding] = useState(""); // adding a product for this code
  const [session, setSession] = useState<Saved[]>([]);
  const [undoProblem, setUndoProblem] = useState("");
  const setMode = (m: MovementKind) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // private browsing: it still changes for now
    }
  };
  const [saved, setSaved] = useState<string | null>(null);
  const [typing, setTyping] = useState(false); // "Type a code instead" form is open
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [lastScan, setLastScan] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  function lookUp(q: string, scanned = false): boolean {
    const { product, matches } = findByCode(products, q);
    if (!product) {
      setCodeError(matches > 1 ? `${matches} products match. Type more of the code.` : `No product has the code ${q}.`);
      setMissing(matches > 1 ? "" : q.trim());
      playScanSound("missing");
      if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
      return false;
    }
    setCodeError("");
    setMissing("");
    setSaved(null);
    setFlash((n) => n + 1);
    playScanSound("found");
    if (navigator.vibrate) navigator.vibrate(60);
    // The same product again: one more of it (count by scanning each item)
    if (scanned && product.id === productId) setQty((n) => (Number.isFinite(n) ? n : 0) + 1);
    else {
      setQty(1);
      onSwitchProduct(product.id);
    }
    return true;
  }

  const camera = useBarcodeCamera(
    videoRef,
    (scanned) => {
      setLastScan(scanned);
      lookUp(scanned, true);
    },
    !adding,
    1000
  );

  // Opened from the menu: nothing is picked until a code is scanned or typed. Opened from a product: that one.
  const p = products.find((x) => x.id === productId);
  if (!products.length) {
    return (
      <div className="fixed inset-0 z-50 bg-scan text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">Add a product first</p>
        <p className="text-sm text-[#C5CEDF] max-w-[320px]">Scanning finds products by their barcode or SKU, so there needs to be at least one product.</p>
        <button type="button" onClick={onClose} className="h-11 px-5 rounded-[10px] bg-coral text-scan font-bold cursor-pointer">
          Close
        </button>
      </div>
    );
  }
  const amount = Number.isFinite(qty) ? qty : 0;
  const preview = p ? newOnHand(p.qty, mode, amount) : 0;

  function findCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!code.trim()) return setCodeError("Type a barcode or SKU.");
    lookUp(code);
  }

  function save() {
    if (!p || !(amount > 0 || mode === "count")) return;
    const ids = recordMovement(p.id, { mode, qty: amount, reason: REASON_FOR[mode], note: "Scanned on phone" });
    if (!ids.length) return;
    playScanSound("saved");
    setSession((list) => [{ ids, productId: p.id, name: p.name, mode, qty: amount, unit: p.unit, total: preview }, ...list]);
    setSaved(`Saved · ${p.name}, new total ${preview} ${p.unit}`);
    setQty(1);
  }

  function undo(i: number) {
    const s = session[i];
    // Bundles save one movement per item: take them all back, or none
    const ok = s.ids.every((id) => undoMovement(id));
    if (!ok) {
      setUndoProblem(`Couldn't undo ${s.name}: something else changed its stock since. Fix it from the product's page.`);
      return;
    }
    setUndoProblem("");
    setSession((list) => list.map((x, j) => (j === i ? { ...x, undone: true } : x)));
    setSaved(null);
  }

  function toggleSound() {
    wakeSound();
    setSound(!sound);
    setSoundOn(!sound);
  }

  function added(product: Product) {
    addProduct(product);
    setAdding("");
    setMissing("");
    setCodeError("");
    setQty(1);
    onSwitchProduct(product.id);
    setSaved(`Added ${product.name}. Now record its stock.`);
  }

  return (
    <div className="fixed inset-0 z-50 bg-scan text-white" onPointerDown={wakeSound}>
      <div className="mx-auto max-w-[480px] h-full flex flex-col overflow-y-auto">
        <header className="flex items-center justify-between px-4 pt-6 pb-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="w-11 h-11 rounded-xl bg-scan-700 flex items-center justify-center cursor-pointer hover:bg-navy-700"
          >
            <X className="w-5 h-5" strokeWidth={2.2} />
          </button>
          <h1 className="text-base font-semibold">Scan barcode</h1>
          <span className="flex gap-2">
          <button
            type="button"
            onClick={toggleSound}
            aria-label="Scanner sounds"
            aria-pressed={sound}
            className="w-11 h-11 rounded-xl bg-scan-700 flex items-center justify-center cursor-pointer hover:bg-navy-700"
          >
            {sound ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          {camera.torch.supported ? (
            <button
              type="button"
              onClick={() => camera.setTorch(!camera.torch.on)}
              aria-label="Flashlight"
              aria-pressed={camera.torch.on}
              className={`w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer ${
                camera.torch.on ? "bg-white text-scan" : "bg-scan-700 hover:bg-navy-700"
              }`}
            >
              <Zap className="w-5 h-5" />
            </button>
          ) : null}
          </span>
        </header>

        <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center gap-4 px-6 py-4">
          <div
            key={flash}
            className={`relative w-[280px] h-[200px] rounded-[20px] overflow-hidden bg-scan-frame flex items-center justify-center ${flash ? "scan-found" : ""}`}
          >
            <video ref={videoRef} muted playsInline aria-label="Camera view" className={`absolute inset-0 w-full h-full object-cover ${camera.state === "on" ? "" : "hidden"}`} />
            <Corner pos="tl" />
            <Corner pos="tr" />
            <Corner pos="bl" />
            <Corner pos="br" />
            {camera.state === "on" && <div className="absolute left-6 right-6 top-[99px] h-0.5 bg-coral" aria-hidden="true" />}
            {camera.state === "starting" && <p className="text-sm text-[#C5CEDF]">Starting the camera…</p>}
            {camera.state === "error" && (
              <div className="flex flex-col items-center gap-2 px-6 text-center text-sm text-[#C5CEDF]">
                <CameraOff className="w-7 h-7" aria-hidden="true" />
                <p role="alert">{camera.error}</p>
              </div>
            )}
          </div>
          {codeError && !typing && (
            <p role="alert" className="text-sm font-semibold text-[#FFC2BC]">
              {codeError}
            </p>
          )}
          {missing && (
            <button
              type="button"
              onClick={() => setAdding(missing)}
              className="h-11 px-4 rounded-[10px] bg-coral text-scan text-sm font-bold cursor-pointer hover:brightness-95 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" strokeWidth={2.6} /> Add as new product
            </button>
          )}
          <div className={`flex items-center gap-2 text-sm font-semibold ${p ? "text-[#B9F0CF]" : "text-[#C5CEDF]"} ${!p && camera.state === "error" ? "hidden" : ""}`} aria-live="polite">
            {p && <Check className="w-[18px] h-[18px]" strokeWidth={2.4} />}
            {saved ?? (!p ? "Point the camera at a barcode" : lastScan ? `Found: ${p.name}` : `Ready: ${p.name}`)}
          </div>
          {typing ? (
            <form onSubmit={findCode} className="w-full max-w-[320px] flex flex-col gap-2">
              <label htmlFor="scan-code" className="text-sm font-semibold">
                Barcode or SKU
              </label>
              <div className="flex gap-2">
                <input
                  id="scan-code"
                  type="text"
                  autoFocus
                  autoComplete="off"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setCodeError("");
                  }}
                  placeholder="e.g. ING-0031"
                  aria-invalid={!!codeError}
                  aria-describedby={codeError ? "scan-code-error" : undefined}
                  className="flex-1 min-w-0 h-11 px-3 rounded-[10px] bg-white text-ink text-[15px] outline-none border-2 border-transparent focus:border-coral"
                />
                <button type="submit" className="h-11 px-4 rounded-[10px] bg-coral text-scan font-bold cursor-pointer hover:brightness-95">
                  Find
                </button>
              </div>
              {codeError && (
                <p id="scan-code-error" className="text-sm font-semibold text-[#FFC2BC]">
                  {codeError}
                </p>
              )}
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setTyping(true)}
              className="h-11 px-4 rounded-[10px] border border-[#3A4A6B] text-sm font-semibold cursor-pointer hover:bg-scan-700"
            >
              Type a code instead
            </button>
          )}
        </div>

        {p ? (
          <section
            aria-labelledby="scan-item"
            className="bg-white text-ink rounded-t-3xl px-5 pt-5 pb-7 flex flex-col gap-4"
          >
            <div className="flex items-center gap-3">
              <ProductTile initial={p.initial} tint={p.tint} photo={p.photo} className="w-[52px] h-[52px] rounded-xl text-[22px]" />
              <div className="flex-1 min-w-0">
                <h2 id="scan-item" className="text-[17px] font-bold">{p.name}</h2>
                <div className="text-[13px] text-muted">
                  {p.loc} · on hand {p.qty} {p.unit}
                </div>
              </div>
            </div>
            <ModeToggle modes={MODES} value={mode} onChange={setMode} />
            <div className="flex items-center justify-between">
              <StepButton dir="down" large onClick={() => setQty((n) => Math.max(0, (Number.isFinite(n) ? n : 0) - 1))} />
              <div className="text-center">
                <label className="sr-only" htmlFor="scan-qty">
                How many
              </label>
              <input
                id="scan-qty"
                type="number"
                inputMode="decimal"
                min={0}
                value={Number.isFinite(qty) ? qty : ""}
                onChange={(e) => setQty(e.target.value === "" ? NaN : Math.max(0, Number(e.target.value)))}
                onBlur={() => !Number.isFinite(qty) && setQty(0)}
                onFocus={(e) => e.target.select()}
                className="w-[120px] text-center font-display text-[40px] font-bold leading-none bg-transparent outline-none border-b-2 border-transparent focus:border-coral [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
                <div className="text-[13px] text-muted mt-1">
                  New total: {preview} {p.unit}
                </div>
              </div>
              <StepButton dir="up" large onClick={() => setQty((n) => (Number.isFinite(n) ? n : 0) + 1)} />
            </div>
            <button
              type="button"
              onClick={save}
              className="h-[52px] rounded-xl bg-accent hover:bg-accent-800 text-white text-base font-bold cursor-pointer"
            >
              Save and scan next
            </button>
            <div className="text-xs text-muted text-center">Works offline</div>
          {undoProblem && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {undoProblem}
            </p>
          )}
          {session.length > 0 && <SessionList session={session} onUndo={undo} />}
          </section>
        ) : (
          <section aria-label="Nothing scanned yet" className="bg-white text-ink rounded-t-3xl px-5 pt-6 pb-8 flex flex-col gap-2 text-center">
            <h2 className="text-[17px] font-bold">Scan a product to start</h2>
            <p className="text-sm text-muted">Its stock shows here, ready to add, take out or recount. No barcode? Use Type a code instead.</p>
          </section>
        )}
      </div>
      {adding && <AddProduct barcode={adding} onAdd={added} onClose={() => setAdding("")} />}
    </div>
  );
}

const DONE: Record<MovementKind, string> = { in: "Added", out: "Took out", count: "Counted" };

/** What was saved since the scanner opened, newest first, each with Undo */
function SessionList({ session, onUndo }: { session: Saved[]; onUndo: (i: number) => void }) {
  return (
    <div className="border-t border-line-soft pt-3">
      <h3 className="text-[13px] font-semibold text-muted mb-1.5">Saved while scanning ({session.filter((s) => !s.undone).length})</h3>
      <ul className="flex flex-col divide-y divide-line-soft text-sm">
        {session.map((s, i) => (
          <li key={s.ids[0]} className={`flex items-center gap-3 py-2 ${s.undone ? "text-muted line-through" : ""}`}>
            <span className="flex-1 min-w-0">
              <span className="font-semibold">{s.name}</span>
              <span className="block text-[13px] text-muted no-underline">
                {DONE[s.mode]} {s.qty} {s.unit} · now {s.total}
              </span>
            </span>
            {s.undone ? (
              <span className="text-[13px] no-underline">Undone</span>
            ) : (
              <button type="button" onClick={() => onUndo(i)} className="min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-navy-700 hover:bg-line-soft cursor-pointer">
                <Undo2 className="w-4 h-4" aria-hidden="true" /> Undo
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

