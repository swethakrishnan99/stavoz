import { BETA_END_DAY, inBeta } from "../lib/beta";
import { useNavigate } from "react-router";
import { openDemoSite } from "../lib/site";
import { BellRing, ClipboardList, RefreshCw, ScanBarcode, Users, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import LogoMark from "./Logo";
import HeroStockCard from "./HeroStockCard";
import { SiteFooter } from "./PublicPage";
import { useReveal } from "../lib/useReveal";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { useStartSetup } from "../lib/useStartSetup";

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: RefreshCw, title: "Syncs with where you sell", text: "Sales on Shopify and Square take stock out by themselves; sales and supplier bills go to QuickBooks. On Pro." },
  { icon: ScanBarcode, title: "Scan with your phone", text: "Use your camera as a barcode scanner. No extra hardware." },
  { icon: BellRing, title: "Low-stock alerts", text: "Set reorder points and see what to buy before you run out." },
  { icon: ClipboardList, title: "Purchase orders", text: "Create a PO, email or download it as a PDF, then receive it." },
  { icon: WifiOff, title: "Works offline", text: "Install it like an app on your phone or computer. Changes sync when you're back online." },
  { icon: Users, title: "Team and roles", text: "Owner, Manager and Staff access, with two-step login." },
];

const primary = "whitespace-nowrap inline-flex items-center justify-center h-12 px-6 rounded-xl bg-accent text-white font-bold hover:bg-accent-800 cursor-pointer transition-colors";
const outline = "whitespace-nowrap inline-flex items-center justify-center h-12 px-6 rounded-xl border-2 border-navy text-navy font-bold hover:bg-cream cursor-pointer transition-colors";

/** The home page a new visitor sees: what Stavoz does, then start free, the demo or sign in */
/** More screenshots under "See Stavoz in action" (public/images; also in the sitemap and index.html) */
const SCREENS = [
  {
    src: "/images/stavoz-product-reorder-forecast.jpg",
    title: "Know when to reorder",
    caption: "Each product shows how long its stock will last and how much to order.",
    alt: "Stavoz product page for all-purpose flour: 6 bags on hand, lasts about 3 days, order 24 today, with best-before batches",
  },
  {
    src: "/images/stavoz-purchase-orders-by-supplier.jpg",
    title: "Order by supplier",
    caption: "One purchase order per supplier for everything that's running low.",
    alt: "Stavoz Order by supplier window listing items to reorder from each supplier, with quantities and an expected delivery date",
  },
  {
    src: "/images/stavoz-supplier-deliveries.jpg",
    title: "Track deliveries",
    caption: "See what's ordered, shipped and late, then receive it in one tap.",
    alt: "Stavoz deliveries page with purchase orders showing ordered, shipped and arrived steps, tracking numbers and Receive buttons",
  },
  {
    src: "/images/stavoz-inventory-reports.jpg",
    title: "Reports",
    caption: "Stock value, what came in and went out each week, waste and best sellers.",
    alt: "Stavoz inventory reports with stock value, stock in and out per week chart, waste and top items by value",
  },
];

export default function Landing() {
  const navigate = useNavigate();
  const { loadDemo, mode } = useInventory();
  const auth = useAuth();
  const signedIn = auth.status === "signedIn";
  const start = useStartSetup();
  const [featuresHeadRef, featuresHeadShown] = useReveal<HTMLHeadingElement>();
  const [featuresRef, featuresShown] = useReveal<HTMLUListElement>();
  const [ctaRef, ctaShown] = useReveal<HTMLDivElement>();
  // Opens the demo (or whatever is already on this device) without wiping it
  const openDemo = () => {
    if (openDemoSite()) return; // on stavoz.app the demo has its own address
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
          <button type="button" onClick={() => navigate("/pricing")} className="hidden sm:inline hover:text-ink cursor-pointer">
            Pricing
          </button>
          <a href="/blog/" className="hidden sm:inline hover:text-ink">
            Blog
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
            <span className="hero-in inline-block bg-[#FDE4E1] text-accent-800 font-bold text-sm uppercase tracking-[0.02em] px-3.5 py-2 rounded-full">
              {inBeta() ? `Free beta · Pro free until ${BETA_END_DAY}` : "Inventory for small businesses"}
            </span>
            <h1 style={{ animationDelay: "0.08s" }} className="hero-in font-display text-[40px] sm:text-[56px] leading-[1.06] font-bold tracking-[-0.02em] mt-5">
              Know what's on your shelves. Reorder before you run out.
            </h1>
            <p style={{ animationDelay: "0.16s" }} className="hero-in mt-5 text-lg sm:text-xl leading-relaxed text-muted max-w-[560px]">
              Stavoz keeps one stock list for makers and small shops that sell in more than one place. Scan with your phone, get low-stock alerts and send purchase orders in a few taps.
            </p>
            <p style={{ animationDelay: "0.2s" }} className="hero-in mt-4 inline-flex items-center gap-2 text-[15px] font-semibold text-ink">
              <RefreshCw className="w-4 h-4 text-accent" aria-hidden="true" />
              Syncs with Shopify, Square and QuickBooks
            </p>
            <div style={{ animationDelay: "0.24s" }} className="hero-in mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={start} className={primary}>
                Start free
              </button>
              <button type="button" onClick={openDemo} className={outline}>
                See the demo
              </button>
            </div>
            <p style={{ animationDelay: "0.32s" }} className="hero-in mt-4 text-sm text-muted">No credit card. Works on phone and computer.</p>
          </div>

          <HeroStockCard />
        </section>

        <section aria-labelledby="screens-h" className="max-w-[1248px] mx-auto px-5 sm:px-8 pb-16 lg:pb-24">
          <h2 id="screens-h" className="font-display text-[28px] sm:text-[36px] font-bold tracking-[-0.01em] mb-8">See Stavoz in action</h2>
          <div className="grid lg:grid-cols-[1fr_260px] gap-6 lg:gap-10 items-end">
            <figure>
              <img
                src="/images/stavoz-inventory-dashboard.jpg"
                width={1280}
                height={800}
                loading="lazy"
                alt="Stavoz inventory dashboard: products, stock value, low and out-of-stock items, a reorder list and recent stock movements"
                className="w-full h-auto rounded-2xl border border-line shadow-[0_20px_50px_rgba(15,30,61,0.15)]"
              />
              <figcaption className="mt-3 text-sm text-muted">The dashboard: what's low, what to reorder today, and what moved.</figcaption>
            </figure>
            <figure className="max-w-[260px] mx-auto lg:mx-0">
              <img
                src="/images/stavoz-inventory-app-phone.jpg"
                width={780}
                height={1560}
                loading="lazy"
                alt="Stavoz inventory app on a phone with Scan to count, low-stock numbers and items that need reordering"
                className="w-full h-auto rounded-[28px] border-[6px] border-navy shadow-[0_20px_50px_rgba(15,30,61,0.2)]"
              />
              <figcaption className="mt-3 text-sm text-muted">On your phone: scan to count stock in or out.</figcaption>
            </figure>
          </div>
          <ul className="grid sm:grid-cols-2 gap-6 lg:gap-8 mt-10">
            {SCREENS.map((s) => (
              <li key={s.src}>
                <figure>
                  <img src={s.src} width={1280} height={800} loading="lazy" alt={s.alt} className="w-full h-auto rounded-xl border border-line shadow-[0_12px_32px_rgba(15,30,61,0.12)]" />
                  <figcaption className="mt-3 text-sm text-muted">
                    <strong className="text-ink font-semibold">{s.title}.</strong> {s.caption}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </section>

        <section id="features" aria-labelledby="features-h" className="bg-white">
          <div className="max-w-[1248px] mx-auto px-5 sm:px-8 py-16 lg:py-20">
            <h2 id="features-h" ref={featuresHeadRef} className={`reveal ${featuresHeadShown ? "reveal-in" : ""} font-display text-[28px] sm:text-[36px] font-bold tracking-[-0.01em] mb-9`}>
              Everything a small business needs. Nothing it doesn't.
            </h2>
            <ul ref={featuresRef} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 lg:gap-7">
              {FEATURES.map(({ icon: Icon, title, text }, i) => (
                <li key={title} style={{ transitionDelay: featuresShown ? `${i * 80}ms` : "0ms" }} className={`feature-card reveal ${featuresShown ? "reveal-in" : ""} bg-[#F6F4F1] rounded-2xl p-6`}>
                  <span className="feature-icon w-10 h-10 rounded-[10px] bg-navy text-white grid place-items-center mb-4 shadow-[inset_0_-5px_0_#F2675A]">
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
          <div ref={ctaRef} className={`reveal ${ctaShown ? "reveal-in" : ""} max-w-[1248px] mx-auto px-5 sm:px-8 py-14 flex flex-wrap items-center justify-between gap-6`}>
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
      <SiteFooter />
    </div>
  );
}
