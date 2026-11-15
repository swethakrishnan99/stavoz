import { Navigate, useLocation, useNavigate } from "react-router";
import { ArrowLeft } from "lucide-react";
import LogoMark, { Wordmark } from "./Logo";
import AccountForm from "./AccountForm";
import { AUTH_PATHS, STEP_TITLES, type AccountStep } from "../lib/authPaths";
import { useAuth } from "../state/authContext";

/** Full-page sign in, create an account and reset password (/login, /signup, /forgot-password) */
export default function AuthPage() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const step = (Object.entries(AUTH_PATHS).find(([, path]) => path === pathname)?.[0] ?? "signIn") as AccountStep;
  const { title, subtitle } = STEP_TITLES[step];

  // No cloud in this build, or already signed in: nothing to do here
  if (!auth.enabled || auth.status === "signedIn") return <Navigate to="/dashboard" replace />;

  return (
    <main className="min-h-screen bg-page flex flex-col items-center px-5 py-10">
      <div className="w-full max-w-[440px] flex flex-col gap-8">
        <div className="flex items-center justify-between gap-4">
          <button type="button" onClick={() => navigate("/")} aria-label="Stavoz home page" className="flex items-center gap-3 cursor-pointer">
            <LogoMark className="w-11 h-11" boxFill="#FFFFFF" boxStroke="#0F1E3D" />
            <Wordmark className="text-ink" />
          </button>
          <button type="button" onClick={() => navigate("/")} className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[10px] border border-input bg-white text-sm font-semibold text-ink hover:bg-line-soft cursor-pointer whitespace-nowrap">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Home
          </button>
        </div>
        <section aria-labelledby="auth-h" className="bg-white border border-line rounded-2xl p-5 sm:p-7 flex flex-col gap-5">
          <div>
            <h1 id="auth-h" className="font-display text-[28px] font-bold leading-tight">
              {title}
            </h1>
            <p className="text-muted mt-1">{subtitle}</p>
          </div>
          {auth.status === "loading" ? (
            <p className="text-sm text-muted">Checking your account…</p>
          ) : (
            <AccountForm step={step} onStep={(next) => navigate(AUTH_PATHS[next], { replace: true })} onDone={() => navigate("/dashboard", { replace: true })} />
          )}
        </section>
        <p className="text-sm text-muted">
          Just looking?{" "}
          <button type="button" onClick={() => navigate("/")} className="font-semibold text-navy-700 hover:underline cursor-pointer">
            Continue without an account
          </button>
        </p>
      </div>
    </main>
  );
}
