import { useEffect, useState } from "react";
import { ArrowRight, Check, ScanBarcode } from "lucide-react";

// The sample card on the landing page. It acts out a delivery: the scanner sweeps, Soy wax goes from
// 0 to 24, "Out" turns "In stock" and one order comes off "On order". Then it starts again.

type Status = "ok" | "low" | "out";
const PILL: Record<Status, { label: string; className: string }> = {
  ok: { label: "In stock", className: "bg-success-100 text-success" },
  low: { label: "Low", className: "bg-danger-100 text-danger" },
  out: { label: "Out", className: "bg-navy text-white" },
};

type Phase = "idle" | "scanning" | "received";
const RECEIVED = 24;

/** Counts up to `to` when `run` turns on, otherwise shows `from` */
function useCount(from: number, to: number, run: boolean, ms = 700) {
  const [n, setN] = useState(from);
  useEffect(() => {
    if (!run) {
      const t = setTimeout(() => setN(from), 0);
      return () => clearTimeout(t);
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setN(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, run, ms]);
  return n;
}

export default function HeroStockCard() {
  const [phase, setPhase] = useState<Phase>("idle");

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const steps: [Phase, number][] = [
      ["idle", 1800],
      ["scanning", 1300],
      ["received", 2800],
    ];
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const [p, ms] = steps[i % steps.length];
      setPhase(p);
      i++;
      timer = setTimeout(next, ms);
    };
    next();
    return () => clearTimeout(timer);
  }, []);

  const received = phase === "received";
  const wax = useCount(0, RECEIVED, received);
  const onOrder = received ? 1 : 2;

  const rows: { name: string; qty: number; status: Status; live?: boolean }[] = [
    { name: "Hand cream 50 ml", qty: 12, status: "ok" },
    { name: "Gift boxes (small)", qty: 3, status: "low" },
    { name: "Soy wax 1 kg", qty: wax, status: received ? "ok" : "out", live: true },
    { name: "Wick pack", qty: 40, status: "ok" },
  ];

  return (
    <div aria-hidden="true" className="hero-float relative bg-white rounded-3xl p-5 sm:p-7 shadow-[0_30px_60px_-20px_rgba(15,30,61,0.25)]">
      <div className="flex items-center justify-between mb-4">
        <span className="text-lg font-bold">Today</span>
        <span className="text-[13px] text-muted flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-success hero-pulse" />
          Synced just now
        </span>
      </div>
      <div className="grid grid-cols-3 gap-3 mb-4">
        {(
          [
            ["Products", "48", ""],
            ["Low stock", "5", "text-accent"],
            ["On order", String(onOrder), ""],
          ] as const
        ).map(([label, value, tone]) => (
          <div key={label} className="bg-[#F6F4F1] rounded-xl p-3.5">
            <div className="text-xs text-muted">{label}</div>
            <div key={value} className={`text-2xl font-bold ${tone} ${label === "On order" && received ? "hero-pop" : ""}`}>
              {value}
            </div>
          </div>
        ))}
      </div>
      {rows.map((item) => (
        <div
          key={item.name}
          className={`grid grid-cols-[1fr_auto_84px] items-center gap-3 py-3 px-1 border-t border-line-soft text-[15px] transition-colors duration-700 ${
            item.live && received ? "bg-success-100/60" : ""
          }`}
        >
          <span>{item.name}</span>
          <span className={`text-muted tabular-nums ${item.live && received ? "text-success font-semibold" : ""}`}>{item.qty} left</span>
          <span key={item.status} className={`text-xs font-bold text-center py-1 rounded-full ${PILL[item.status].className} ${item.live && received ? "hero-pop" : ""}`}>
            {PILL[item.status].label}
          </span>
        </div>
      ))}
      <div className="relative mt-4 bg-navy text-white rounded-xl px-4 py-3.5 flex items-center justify-between text-sm overflow-hidden">
        {phase === "scanning" && <span className="hero-laser absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-coral/70 to-transparent" />}
        <span className="relative flex items-center gap-2">
          {received ? (
            <>
              <span className="w-5 h-5 rounded-full bg-success grid place-items-center hero-pop">
                <Check className="w-3 h-3" strokeWidth={3.5} />
              </span>
              Received {RECEIVED} × Soy wax 1 kg
            </>
          ) : phase === "scanning" ? (
            <>
              <ScanBarcode className="w-4 h-4" />
              Scanning delivery…
            </>
          ) : (
            "Scan a barcode to update stock"
          )}
        </span>
        <span className="relative font-bold flex items-center gap-1">
          Scan <ArrowRight className="w-4 h-4" />
        </span>
      </div>
    </div>
  );
}
