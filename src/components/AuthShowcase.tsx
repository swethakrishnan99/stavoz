import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import LogoMark from "./Logo";

// The left half of the sign-in pages on large screens: what Stavoz does, glass boxes like the logo, and a
// "Needs reordering" card that plays itself: a pointer clicks Reorder and a purchase order pops up.

type Pal = [string, string, string];
const PALS: Record<"A" | "B", Pal> = { A: ["#FFFFFF", "#D6E0F7", "#7D96D6"], B: ["#FFD3CD", "#F79A8F", "#F2675A"] };

function Cube({ cx, cy, s, pal, opacity = 1 }: { cx: number; cy: number; s: number; pal: "A" | "B"; opacity?: number }) {
  const h = s / 2;
  const w = s * 0.866;
  const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const edge = `url(#sz-${pal}E)`;
  return (
    <g opacity={opacity} filter="url(#sz-glow)">
      <polygon points={pts([[cx - w, cy - s + h], [cx, cy], [cx, cy + s], [cx - w, cy + h]])} fill={`url(#sz-${pal}L)`} stroke={edge} strokeWidth="1.6" />
      <polygon points={pts([[cx, cy], [cx + w, cy - s + h], [cx + w, cy + h], [cx, cy + s]])} fill={`url(#sz-${pal}R)`} stroke={edge} strokeWidth="1.6" />
      <polygon points={pts([[cx, cy - s], [cx + w, cy - s + h], [cx, cy], [cx - w, cy - s + h]])} fill={`url(#sz-${pal}T)`} stroke={edge} strokeWidth="1.6" />
      <polyline points={pts([[cx - w * 0.8, cy - s + h * 1.1], [cx, cy - s * 0.15], [cx + w * 0.8, cy - s + h * 1.1]])} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="1.2" />
    </g>
  );
}

function GlassBoxes() {
  const W = 400;
  const H = 400;
  const e = 64;
  const w = e * 0.866;
  const cx = W / 2;
  const cy = H * 0.52;
  const bx = cx + w * 1.65;
  const by = cy + e * 1.35;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="overflow-visible" aria-hidden="true">
      <defs>
        <filter id="sz-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="0" stdDeviation="8" floodColor="#F2675A" floodOpacity=".9" />
        </filter>
        <filter id="sz-blur" x="-150%" y="-150%" width="400%" height="400%">
          <feGaussianBlur stdDeviation="40" />
        </filter>
        {(Object.entries(PALS) as ["A" | "B", Pal][]).map(([k, [a, b, c]]) => (
          <g key={k}>
            <linearGradient id={`sz-${k}T`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={a} stopOpacity=".85" />
              <stop offset="1" stopColor={b} stopOpacity=".45" />
            </linearGradient>
            <linearGradient id={`sz-${k}L`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={b} stopOpacity=".6" />
              <stop offset="1" stopColor={c} stopOpacity=".25" />
            </linearGradient>
            <linearGradient id={`sz-${k}R`} x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={a} stopOpacity=".5" />
              <stop offset="1" stopColor={c} stopOpacity=".2" />
            </linearGradient>
            <linearGradient id={`sz-${k}E`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity=".9" />
              <stop offset=".5" stopColor={a} />
              <stop offset="1" stopColor={c} />
            </linearGradient>
          </g>
        ))}
      </defs>
      <circle cx={W * 0.52} cy={H * 0.5} r="130" fill="#F2675A" opacity=".55" filter="url(#sz-blur)" />
      <circle cx={W * 0.3} cy={H * 0.7} r="90" fill="#7D96D6" opacity=".5" filter="url(#sz-blur)" />
      <path d={`M${W * 0.72} ${H * 0.42} C ${W * 0.86} ${H * 0.42}, ${W * 0.86} ${H * 0.28}, ${W - 10} ${H * 0.28}`} fill="none" stroke="#F2675A" strokeWidth="2" opacity=".6" />
      <Cube cx={cx - w} cy={cy + e / 2} s={e} pal="A" />
      <Cube cx={cx + w} cy={cy + e / 2} s={e} pal="B" />
      <Cube cx={cx} cy={cy - e / 2} s={e} pal="A" />
      <Cube cx={W * 0.85} cy={H * 0.82} s={24} pal="B" opacity={0.7} />
      <Cube cx={W * 0.86} cy={H * 0.16} s={20} pal="A" opacity={0.6} />
      <g className="sz-badge" style={{ transformOrigin: `${bx}px ${by}px` }}>
        <circle cx={bx} cy={by} r="22" fill="#F2675A" stroke="rgba(255,255,255,.75)" strokeWidth="2" />
        <polyline points={`${bx - 9},${by} ${bx - 2},${by + 7} ${bx + 10},${by - 8}`} fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

interface Item {
  name: string;
  left: string;
  status: "Low" | "Out" | "In stock";
  supplier?: string;
}
const ITEMS: Item[] = [
  { name: "Sourdough flour 10 kg", left: "2 left", status: "Low", supplier: "Bakers Supply" },
  { name: "Cake boxes 10 in", left: "48 left", status: "In stock" },
  { name: "Vanilla extract", left: "0 left", status: "Out", supplier: "Dairyland Foods" },
];
const PILL = { Low: "bg-[#FDE4E1] text-accent", Out: "bg-navy text-white border border-white/30", "In stock": "bg-success-100 text-success" };
const ORDERED = "bg-[rgba(111,227,168,.18)] text-[#9BF0C4]";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Plays the reorder demo on a loop, unless the person prefers less motion */
function useReorderDemo(panel: React.RefObject<HTMLDivElement | null>) {
  const [ordered, setOrdered] = useState<number | null>(null);
  const [pressed, setPressed] = useState<number | null>(null);
  const [toast, setToast] = useState<{ po: number; supplier: string } | null>(null);
  const cursor = useRef<SVGSVGElement>(null);
  const ripple = useRef<HTMLSpanElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const el = panel.current;
    if (reduced || !el || typeof el.animate !== "function") return;
    let stopped = false;
    let pos = { x: el.clientWidth - 70, y: el.clientHeight - 40 };
    const c = cursor.current!;
    c.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    const centre = (t: Element) => {
      const p = el.getBoundingClientRect();
      const r = t.getBoundingClientRect();
      return { x: r.left - p.left + r.width / 2, y: r.top - p.top + r.height / 2 };
    };
    const move = async (to: { x: number; y: number }, ms: number) => {
      const a = c.animate([{ transform: `translate(${pos.x}px, ${pos.y}px)` }, { transform: `translate(${to.x}px, ${to.y}px)` }], {
        duration: ms,
        easing: "cubic-bezier(.55,.05,.25,1)",
        fill: "forwards",
      });
      pos = to;
      await a.finished.catch(() => {});
    };

    (async () => {
      let po = 1046;
      await wait(800);
      for (let i = 0; !stopped; i++) {
        const index = ITEMS.findIndex((it, n) => it.supplier && n >= (i % 2) * 2);
        const btn = buttons.current[index];
        if (!btn) return;
        c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "forwards" });
        const t = centre(btn);
        await move({ x: t.x - 4, y: t.y - 6 }, 1100);
        if (stopped) return;
        await wait(150);
        setPressed(index);
        const r = ripple.current!;
        r.style.left = `${t.x - 6}px`;
        r.style.top = `${t.y - 6}px`;
        r.animate([{ opacity: 0.9, transform: "scale(1)" }, { opacity: 0, transform: "scale(4)" }], { duration: 500, easing: "ease-out" });
        await wait(130);
        setPressed(null);
        setOrdered(index);
        setToast({ po: po++, supplier: ITEMS[index].supplier! });
        el.querySelector(".sz-badge")?.animate([{ transform: "scale(1)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 600 });
        await move({ x: pos.x + 70, y: pos.y + 70 }, 700);
        c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
        await wait(1700);
        if (stopped) return;
        await toastRef.current?.animate([{ opacity: 1, transform: "translateY(0) rotate(-2deg)" }, { opacity: 0, transform: "translateY(20px) rotate(-2deg)" }], { duration: 400, fill: "forwards" }).finished.catch(() => {});
        setToast(null);
        setOrdered(null);
        await wait(500);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [panel]);

  // The purchase order springs in each time it appears
  useEffect(() => {
    if (!toast || !toastRef.current?.animate) return;
    toastRef.current.animate(
      [
        { opacity: 0, transform: "translateY(40px) scale(.85) rotate(0deg)" },
        { opacity: 1, transform: "translateY(-6px) scale(1.04) rotate(-2deg)", offset: 0.7 },
        { opacity: 1, transform: "translateY(0) scale(1) rotate(-2deg)" },
      ],
      { duration: 650, easing: "cubic-bezier(.2,.9,.3,1)", fill: "forwards" }
    );
  }, [toast]);

  return { ordered, pressed, toast, cursor, ripple, toastRef, buttons };
}

export default function AuthShowcase() {
  const panel = useRef<HTMLDivElement>(null);
  const { ordered, pressed, toast, cursor, ripple, toastRef, buttons } = useReorderDemo(panel);

  return (
    <div
      ref={panel}
      aria-hidden="true"
      className="relative h-full min-h-[760px] rounded-[28px] overflow-hidden text-white select-none bg-[radial-gradient(460px_380px_at_78%_60%,rgba(242,103,90,.22),transparent_70%),radial-gradient(520px_420px_at_70%_55%,#1F3361,transparent_70%),linear-gradient(160deg,#0F1E3D,#0A1428)]"
    >
      <div className="absolute inset-0 [background-image:linear-gradient(rgba(255,255,255,.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.05)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:radial-gradient(circle_at_70%_60%,#000,transparent_70%)]" />
      <div className="absolute right-[-40px] bottom-[170px] scale-[.72] xl:scale-100 origin-bottom-right">
        <GlassBoxes />
      </div>

      <div className="relative px-14 pt-11 flex items-center gap-2.5 text-2xl font-extrabold">
        <LogoMark className="w-11 h-11" />
        <span>
          Stav<span className="text-coral">oz</span>
        </span>
      </div>
      <div className="relative px-14 mt-16">
        <p className="font-display text-[46px] xl:text-[48px] leading-[1.06] font-bold tracking-[-0.025em] bg-[linear-gradient(100deg,#FFFFFF_15%,#F79A8F_75%,#F2675A)] bg-clip-text text-transparent">
          Your stock,
          <br />
          counted and in order.
        </p>
        <ul className="mt-6 flex flex-col gap-3.5 text-base text-[#E6EBF7]">
          {["Scan barcodes with your phone", "Low-stock alerts before you run out", "Works offline, syncs when you're back"].map((t) => (
            <li key={t} className="flex items-center gap-3">
              <span className="w-6 h-6 rounded-full bg-coral grid place-items-center shadow-[0_0_14px_rgba(242,103,90,.67)]">
                <Check className="w-3.5 h-3.5" strokeWidth={3.4} />
              </span>
              {t}
            </li>
          ))}
        </ul>
      </div>

      <div className="absolute left-14 bottom-[110px] w-[372px] p-[18px_20px] rounded-[20px] bg-white/[.08] border border-white/[.18] backdrop-blur-[14px] shadow-[0_24px_50px_-20px_rgba(5,10,30,.6)]">
        <div className="flex items-center justify-between mb-1">
          <b className="text-[15px]">Needs reordering</b>
          <span className="text-xs text-[#D3DBEF] flex items-center gap-1.5">
            <span className="w-[7px] h-[7px] rounded-full bg-[#6FE3A8] shadow-[0_0_8px_#6FE3A8]" />
            Synced
          </span>
        </div>
        {ITEMS.map((it, i) => {
          const isOrdered = ordered === i;
          return (
            <div key={it.name} className={`flex items-center justify-between gap-2.5 py-2.5 border-t border-white/[.14] transition-colors duration-700 ${isOrdered ? "bg-white/[.06]" : ""}`}>
              <span className="flex flex-col gap-0.5 text-sm">
                <b className="font-semibold">{it.name}</b>
                <span className="text-xs text-[#D3DBEF] flex items-center gap-1.5">
                  {it.left}
                  {it.supplier && (
                    <>
                      <span>·</span>
                      <span className={`text-[10.5px] font-bold px-2 py-px rounded-full ${isOrdered ? ORDERED : PILL[it.status]}`}>{isOrdered ? "On order" : it.status}</span>
                    </>
                  )}
                </span>
              </span>
              {it.supplier ? (
                <span
                  ref={(b) => {
                    buttons.current[i] = b;
                  }}
                  className={`text-[12.5px] font-bold rounded-[10px] px-3 py-[7px] transition-transform duration-100 ${pressed === i ? "scale-90" : ""} ${
                    isOrdered ? "bg-[rgba(111,227,168,.18)] text-[#9BF0C4] border border-[rgba(111,227,168,.45)]" : "bg-gradient-to-r from-[#E2554A] to-accent shadow-[0_6px_14px_-6px_rgba(242,103,90,.9)]"
                  }`}
                >
                  {isOrdered ? "✓ Ordered" : "Reorder"}
                </span>
              ) : (
                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${PILL[it.status]}`}>{it.status}</span>
              )}
            </div>
          );
        })}
      </div>

      {toast && (
        <div ref={toastRef} className="absolute left-[400px] bottom-9 px-4 py-[13px] flex items-center gap-3 rounded-2xl bg-white/[.08] border border-white/[.18] backdrop-blur-[14px] shadow-[0_24px_50px_-20px_rgba(5,10,30,.6)] opacity-0">
          <span className="w-8 h-8 rounded-[10px] bg-coral grid place-items-center shadow-[0_0_16px_#F2675A]">
            <Check className="w-3.5 h-3.5" strokeWidth={3.4} />
          </span>
          <span className="text-[13px]">
            <b className="block text-sm">PO #{toast.po} placed</b>
            <span className="text-[#D3DBEF]">{toast.supplier} · 1 item</span>
          </span>
        </div>
      )}

      <svg ref={cursor} width="26" height="30" viewBox="0 0 26 30" className="absolute left-0 top-0 z-10 opacity-0 drop-shadow-[0_4px_8px_rgba(0,0,0,.45)]">
        <path d="M3 2 L3 24 L9 18.5 L13 27.5 L17 25.8 L13 17 L21 17 Z" fill="#fff" stroke="#0F1E3D" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <span ref={ripple} className="absolute w-3 h-3 rounded-full border-2 border-white opacity-0 pointer-events-none z-[9]" />
    </div>
  );
}
