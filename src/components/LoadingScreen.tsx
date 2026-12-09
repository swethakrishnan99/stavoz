import { useEffect } from "react";
import { useInventory } from "../state/inventoryContext";
import { loadingScreenUp } from "../lib/appUpdate";
import { useSignOut } from "../lib/useSignOut";

// The logo, drawn so each box can drop into place on its own: bottom left, bottom right, then the top
const BOXES: [number, number][] = [
  [10, 43.2],
  [38, 43.2],
  [24, 19.2],
];

/** The Stavoz logo, building itself: three boxes stack up, then the tick pops in (loops) */
export function LogoLoader({ className = "w-28 h-28" }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={`overflow-visible ${className}`} aria-hidden="true">
      {BOXES.map(([x, y], i) => (
        <g key={i} className="logo-load-box" style={{ animationDelay: `${i * 0.18}s` }}>
          <g transform={`translate(${x} ${y}) scale(0.6)`} fill="#0F1E3D" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M38 30 L60 19 L82 30 L60 41 Z" />
            <path d="M38 30 V56 L60 67 V41 Z" />
            <path d="M82 30 V56 L60 67 V41 Z" />
          </g>
        </g>
      ))}
      <g className="logo-load-tick" style={{ transformOrigin: "92px 84px" }}>
        <circle cx="92" cy="84" r="17" fill="#F2675A" stroke="#0F1E3D" strokeWidth="5" />
        <polyline points="84,84 90,90 100,78" fill="none" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** Shown while a signed-in person's business downloads, instead of the demo or old data */
export default function LoadingScreen() {
  const { cloud } = useInventory();
  const { signOut, dialog } = useSignOut();
  const failed = cloud.status === "error" || cloud.status === "offline";
  // While this is up, a newer Stavoz can be switched to without anyone seeing the page reload
  useEffect(() => {
    loadingScreenUp(true);
    return () => loadingScreenUp(false);
  }, []);

  return (
    <main
      role="status"
      aria-live="polite"
      className="min-h-screen grid place-items-center px-6 text-white bg-[radial-gradient(520px_420px_at_50%_42%,rgba(242,103,90,.20),transparent_70%),radial-gradient(700px_520px_at_50%_45%,#1F3361,transparent_70%),linear-gradient(160deg,#0F1E3D,#0A1428)]"
    >
      <div className="flex flex-col items-center text-center max-w-[360px]">
        <div className="relative">
          <div className="absolute inset-[-30px] rounded-full bg-coral/25 blur-3xl logo-load-glow" aria-hidden="true" />
          <LogoLoader className="relative w-28 h-28" />
        </div>
        <p className="mt-6 text-[28px] font-extrabold tracking-[-0.3px]">
          Stav<span className="text-coral">oz</span>
        </p>
        {failed ? (
          <>
            <p className="mt-4 text-[#D3DBEF]">
              {cloud.status === "offline" ? "You're offline. Your stock will load when you're back online." : "Your stock couldn't load. Check your connection and try again."}
            </p>
            <div className="mt-6 flex gap-3">
              <button type="button" onClick={() => void cloud.syncNow()} className="h-11 px-5 rounded-xl bg-gradient-to-r from-[#E2554A] to-accent font-bold cursor-pointer">
                Try again
              </button>
              <button type="button" onClick={() => void signOut()} className="h-11 px-5 rounded-xl border border-white/30 bg-white/5 font-semibold cursor-pointer">
                Sign out
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-[#D3DBEF]">{cloud.loadingName ? `Loading ${cloud.loadingName}…` : "Getting your stock ready…"}</p>
            <div className="mt-6 w-48 h-1 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
              <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-coral to-transparent logo-load-bar" />
            </div>
          </>
        )}
      </div>
      {dialog}
    </main>
  );
}
