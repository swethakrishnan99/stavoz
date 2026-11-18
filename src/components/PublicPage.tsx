import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import LogoMark from "./Logo";
import { useAuth } from "../state/authContext";
import { useStartSetup } from "../lib/useStartSetup";
import { SUPPORT_EMAIL } from "../lib/site";

const primary =
  "whitespace-nowrap inline-flex items-center justify-center h-10 sm:h-11 px-4 sm:px-5 rounded-xl bg-accent text-white text-[15px] font-bold hover:bg-accent-800 cursor-pointer transition-colors";

/** The links at the bottom of the home page and the public pages */
export function SiteFooter() {
  const navigate = useNavigate();
  const link = "hover:text-white cursor-pointer";
  return (
    <footer className="bg-navy text-navy-text border-t border-white/10">
      <div className="max-w-[1248px] mx-auto px-5 sm:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-sm">
        <span>© {new Date().getFullYear()} Stavoz</span>
        <nav aria-label="Site" className="flex flex-wrap gap-x-6 gap-y-2">
          {/* the blog is plain pages outside the app, so a normal link */}
          <a className={link} href="/blog/">
            Blog
          </a>
          <button type="button" className={link} onClick={() => navigate("/pricing")}>
            Pricing
          </button>
          <button type="button" className={link} onClick={() => navigate("/help")}>
            Help
          </button>
          <button type="button" className={link} onClick={() => navigate("/privacy")}>
            Privacy
          </button>
          <button type="button" className={link} onClick={() => navigate("/terms")}>
            Terms
          </button>
          <a className={link} href={`mailto:${SUPPORT_EMAIL}`}>
            {SUPPORT_EMAIL}
          </a>
        </nav>
      </div>
    </footer>
  );
}

/** Header, page and footer for Pricing, Help, Privacy and Terms */
export default function PublicPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const start = useStartSetup();
  const signedIn = auth.status === "signedIn";
  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4F1] text-ink">
      <header className="max-w-[1248px] w-full mx-auto px-5 sm:px-8 py-6 flex items-center justify-between gap-4">
        <button type="button" onClick={() => navigate("/")} className="flex items-center gap-2.5 sm:gap-3 shrink-0 cursor-pointer" aria-label="Stavoz home page">
          <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-navy grid place-items-center">
            <LogoMark className="w-9 h-9 sm:w-10 sm:h-10" />
          </span>
          <span className="text-[22px] sm:text-[26px] font-extrabold tracking-[-0.3px]">
            Stav<span className="text-accent">oz</span>
          </span>
        </button>
        <nav aria-label="Pages" className="flex items-center gap-4 sm:gap-8 text-[15px] text-muted whitespace-nowrap">
          <button type="button" onClick={() => navigate("/pricing")} className="hidden sm:inline hover:text-ink cursor-pointer">
            Pricing
          </button>
          <button type="button" onClick={() => navigate("/help")} className="hidden sm:inline hover:text-ink cursor-pointer">
            Help
          </button>
          {signedIn ? (
            <button type="button" onClick={() => navigate("/dashboard")} className={primary}>
              Open app
            </button>
          ) : (
            <button type="button" onClick={start} className={primary}>
              Try it free
            </button>
          )}
        </nav>
      </header>
      <main className="page-anim flex-1 max-w-[880px] w-full mx-auto px-5 sm:px-8 pt-6 pb-16">
        <h1 className="font-display text-[36px] sm:text-[44px] leading-[1.08] font-bold tracking-[-0.02em]">{title}</h1>
        {intro && <p className="mt-3 text-[17px] text-muted max-w-[640px]">{intro}</p>}
        <div className="mt-8">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
