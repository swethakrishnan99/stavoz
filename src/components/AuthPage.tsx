import { Navigate, useLocation, useNavigate } from "react-router";
import { openDemoSite } from "../lib/site";
import { ArrowLeft } from "lucide-react";
import LogoMark, { Wordmark } from "./Logo";
import AccountForm from "./AccountForm";
import AuthShowcase from "./AuthShowcase";
import { AUTH_PATHS, STEP_TITLES, type AccountStep } from "../lib/authPaths";
import { hasShopifyLaunch } from "../lib/shopifyApi";
import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";
import { setupNextPending } from "../lib/setupNext";

/**
 * Full-page sign in, create an account and reset password (/login, /signup, /forgot-password).
 * Large screens: the animated Stavoz panel on the left and the form on the right. Phones: just the form.
 */
export default function AuthPage() {
  const auth = useAuth();
  const { mode, loadDemo } = useInventory();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const step = (Object.entries(AUTH_PATHS).find(([, path]) => path === pathname)?.[0] ?? "signIn") as AccountStep;
  const settingUp = setupNextPending() && step !== "forgot"; // came from "Set up my business"
  const { title } = STEP_TITLES[step];
  const subtitle = settingUp
    ? step === "signUp"
      ? "Create a free account to set up your business. It's saved to the cloud, so it's safe on every device."
      : "Sign in to set up your business."
    : STEP_TITLES[step].subtitle;

  // No cloud in this build, or already signed in: nothing to do here
  if (!auth.enabled || auth.status === "signedIn") return <Navigate to={auth.status === "signedIn" && hasShopifyLaunch() ? "/settings/apps" : "/dashboard"} replace />;

  const tryDemo = () => {
    if (openDemoSite()) return;
    if (mode === null) loadDemo();
    navigate("/dashboard");
  };

  return (
    <div className="min-h-screen bg-[#F6F4F1] lg:grid lg:grid-cols-[minmax(560px,700px)_1fr] lg:gap-0 lg:p-4">
      <div className="hidden lg:block">
        <AuthShowcase />
      </div>

      <main className="relative min-h-screen lg:min-h-0 flex flex-col px-5 sm:px-10 lg:px-16 py-6 lg:py-6">
        <div className="relative flex items-center justify-between lg:justify-end gap-4">
          <button type="button" onClick={() => navigate("/")} aria-label="Stavoz home page" className="lg:hidden flex items-center gap-2.5 cursor-pointer">
            <LogoMark className="w-10 h-10" boxFill="#F6F4F1" boxStroke="#0F1E3D" />
            <Wordmark className="text-ink" />
          </button>
          <button type="button" onClick={() => navigate("/")} className="inline-flex items-center gap-1.5 h-10 px-2 text-[15px] font-semibold text-muted hover:text-ink cursor-pointer whitespace-nowrap">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to home
          </button>
        </div>

        <div className="relative flex-1 flex items-center justify-center py-8">
          <section aria-labelledby="auth-h" className="w-full max-w-[420px]">
            <h1 id="auth-h" className="font-display text-[32px] sm:text-[38px] font-bold leading-tight tracking-[-0.02em] text-ink">
              {title}
            </h1>
            <p className="text-muted text-[17px] mt-2">{subtitle}</p>
            <div className="mt-8">
              {auth.status === "loading" ? (
                <p className="text-sm text-muted">Checking your account…</p>
              ) : (
                <AccountForm step={step} onStep={(next) => navigate(AUTH_PATHS[next], { replace: true })} onDone={() => navigate(hasShopifyLaunch() ? "/settings/apps" : setupNextPending() ? "/start" : "/dashboard", { replace: true })} onTryDemo={tryDemo} />
              )}
            </div>
          </section>
        </div>
        <p className="relative text-center text-[13px] text-[#9AA1B2]">© {new Date().getFullYear()} Stavoz</p>
      </main>
    </div>
  );
}
