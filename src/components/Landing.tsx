import { useNavigate } from "react-router";
import { ArrowRight, BarChart3, BellRing, ClipboardList, ScanBarcode, Users, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import LogoMark from "./Logo";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { useStartSetup } from "../lib/useStartSetup";

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ScanBarcode, title: "Scan with your phone", text: "Use your camera as a barcode scanner. No extra hardware." },
  { icon: BellRing, title: "Low-stock alerts", text: "Set reorder points and see what to buy before you run out." },
  { icon: ClipboardList, title: "Purchase orders", text: "Create a PO, email or download it as a PDF, then receive it." },
  { icon: WifiOff, title: "Works offline", text: "Install it like an app. Changes sync when you're back online." },
  { icon: Users, title: "Team and roles", text: "Owner, Manager and Staff access, with two-step login." },
  { icon: BarChart3, title: "Reports", text: "Stock value by category and what moved this week." },
];

// The sample shown in the hero card
const SAMPLE: { name: string; qty: number; status: "ok" | "low" | "out" }[] = [
  { name: "Hand cream 50 ml", qty: 12, status: "ok" },
  { name: "Gift boxes (small)", qty: 3, status: "low" },
  { name: "Soy wax 1 kg", qty: 0, status: "out" },
  { name: "Wick pack", qty: 40, status: "ok" },
];

const PILL = {
  ok: { label: "In stock", className: "bg-success-100 text-success" },
  low: { label: "Low", className: "bg-danger-100 text-danger" },
  out: { label: "Out", className: "bg-navy text-white" },
};

const primary = "whitespace-nowrap inline-flex items-center justify-center h-12 px-6 rounded-xl bg-accent text-white font-bold hover:bg-accent-800 cursor-pointer transition-colors";
const outline = "whitespace-nowrap inline-flex items-center justify-center h-12 px-6 rounded-xl border-2 border-navy text-navy font-bold hover:bg-white cursor-pointer transition-colors";

/** The home page a new visitor sees: what Stavoz does, then start free, the demo or sign in */
export default function Landing() {
  const navigate = useNavigate();
  const { loadDemo, mode } = useInventory();
  const auth = useAuth();
  const signedIn = auth.status === "signedIn";
  const start = useStartSetup();
  // Opens the demo (or whatever is already on this device) without wiping it
  const openDemo = () => {
    if (mode === null) loadDemo();
    navigate("/dashboard");
  };

  return (
    <div className="min-h-screen bg-[#F6F4F1] text-ink">
      <header className="max-w-[1248px] mx-auto px-5 sm:px-8 py-6 flex items-center justify-between gap-4">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center gap-2.5 sm:gap-3 shrink-0 cursor-pointer" aria-label="Stavoz, back to top">
          <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-navy grid place-items-center">
            <LogoMark className="w-9 h-9 sm:w-10 sm:h-10" />
          </span>
          <span className="text-[22px] sm:text-[26px] font-extrabold tracking-[-0.3px]">
            Stav<span className="text-accent">oz</span>
          </span>
        </button>
        <nav aria-label="Home" className="flex items-center gap-4 sm:gap-8 text-[15px] text-muted whitespace-nowrap">
          <a href="#features" onClick={(e) => { e.preventDefault(); document.getElementById("features")?.scrollIntoView({ behavior: "smooth" }); }} className="hidden sm:inline hover:text-ink">
            Features
          </a>
          {auth.enabled && !signedIn && (
            <button type="button" onClick={() => navigate("/login")} className="hover:text-ink cursor-pointer">
              Sign in
            </button>
          )}
          {/* Open app only for someone signed in (or a build without accounts that has data here); everyone else signs up */}
          {signedIn || (!auth.enabled && mode !== null) ? (
            <button type="button" onClick={() => navigate("/dashboard")} className={`${primary} h-10 sm:h-11 px-4 sm:px-5 text-[15px]`}>
              Open app
            </button>
          ) : (
            <button type="button" onClick={start} className={`${primary} h-10 sm:h-11 px-4 sm:px-5 text-[15px]`}>
              Try it free
            </button>
          )}
        </nav>
      </header>

      <main id="top">
        <section className="max-w-[1248px] mx-auto px-5 sm:px-8 pt-8 pb-16 lg:pt-14 lg:pb-24 grid lg:grid-cols-[1.05fr_1fr] gap-12 lg:gap-16 items-center">
          <div>
            <span className="inline-block bg-[#FDE4E1] text-accent-800 font-bold text-sm uppercase tracking-[0.02em] px-3.5 py-2 rounded-full">
              Inventory for small businesses
            </span>
            <h1 className="font-display text-[40px] sm:text-[56px] leading-[1.06] font-bold tracking-[-0.02em] mt-5">
              Know what's on your shelves. Reorder before you run out.
            </h1>
            <p className="mt-5 text-lg sm:text-xl leading-relaxed text-muted max-w-[560px]">
              Stavoz is a simple stock tracker for small shops and home businesses. Scan barcodes with your phone, get low-stock alerts and send purchase orders in a few taps.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={start} className={primary}>
                Start free
              </button>
              <button type="button" onClick={openDemo} className={outline}>
                See the demo
              </button>
            </div>
            <p className="mt-4 text-sm text-muted">No credit card. Works on phone and computer.</p>
          </div>

          <div aria-hidden="true" className="bg-white rounded-3xl p-5 sm:p-7 shadow-[0_30px_60px_-20px_rgba(15,30,61,0.25)]">
            <div className="flex items-center justify-between mb-4">
              <span className="text-lg font-bold">Today</span>
              <span className="text-[13px] text-muted">Synced just now</span>
            </div>
            <div className="grid grid-cols-3 gap-3 mb-4">
              {[
                ["Products", "48", ""],
                ["Low stock", "5", "text-accent"],
                ["On order", "2", ""],
              ].map(([label, value, tone]) => (
                <div key={label} className="bg-[#F6F4F1] rounded-xl p-3.5">
                  <div className="text-xs text-muted">{label}</div>
                  <div className={`text-2xl font-bold ${tone}`}>{value}</div>
                </div>
              ))}
            </div>
            {SAMPLE.map((item) => (
              <div key={item.name} className="grid grid-cols-[1fr_auto_84px] items-center gap-3 py-3 px-1 border-t border-line-soft text-[15px]">
                <span>{item.name}</span>
                <span className="text-muted">{item.qty} left</span>
                <span className={`text-xs font-bold text-center py-1 rounded-full ${PILL[item.status].className}`}>{PILL[item.status].label}</span>
              </div>
            ))}
            <div className="mt-4 bg-navy text-white rounded-xl px-4 py-3.5 flex items-center justify-between text-sm">
              <span>Scan a barcode to update stock</span>
              <span className="font-bold flex items-center gap-1">
                Scan <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </div>
        </section>

        <section id="features" aria-labelledby="features-h" className="bg-white">
          <div className="max-w-[1248px] mx-auto px-5 sm:px-8 py-16 lg:py-20">
            <h2 id="features-h" className="font-display text-[28px] sm:text-[36px] font-bold tracking-[-0.01em] mb-9">
              Everything a small business needs. Nothing it doesn't.
            </h2>
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 lg:gap-7">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <li key={title} className="bg-[#F6F4F1] rounded-2xl p-6">
                  <span className="w-10 h-10 rounded-[10px] bg-navy text-white grid place-items-center mb-4 shadow-[inset_0_-5px_0_#F2675A]">
                    <Icon className="w-5 h-5 -mt-1" aria-hidden="true" />
                  </span>
                  <h3 className="text-[19px] font-bold mb-2">{title}</h3>
                  <p className="text-[15px] leading-normal text-muted">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="start-h" className="bg-navy text-white">
          <div className="max-w-[1248px] mx-auto px-5 sm:px-8 py-14 flex flex-wrap items-center justify-between gap-6">
            <div>
              <h2 id="start-h" className="font-display text-[26px] sm:text-[32px] font-bold">
                Start tracking your stock today
              </h2>
              <p className="mt-2 text-[17px] text-navy-text">Free to start. Set up in minutes with a template for your type of business.</p>
            </div>
            <button type="button" onClick={start} className={primary}>
              Try Stavoz free
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
