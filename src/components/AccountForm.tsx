import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, Lock, Mail, Sparkles, User } from "lucide-react";
import { useAuth } from "../state/authContext";
import type { AccountStep } from "../lib/authPaths";
import { passwordStrength, STRENGTH_LABELS as STRENGTH } from "../lib/passwordStrength";

const fieldClass =
  "flex items-center gap-2.5 h-[52px] px-4 rounded-[14px] border-[1.5px] border-input bg-white text-ink transition-shadow focus-within:border-coral focus-within:shadow-[0_0_0_4px_rgba(242,103,90,0.15)]";
const inputClass = "flex-1 min-w-0 h-full bg-transparent outline-none text-[15px] font-normal placeholder:text-[#9AA1B2]";
const linkClass = "font-semibold text-accent hover:underline cursor-pointer";

interface AccountFormProps {
  step: AccountStep;
  onStep: (next: AccountStep) => void;
  /** Signed in (or signed up without needing to confirm the email) */
  onDone: () => void;
  /** Shows "Try the demo bakery instead" */
  onTryDemo?: () => void;
}


function Field({ id, label, icon, aside, children, hint }: { id: string; label: string; icon: ReactNode; aside?: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-sm font-semibold">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        {aside}
      </div>
      <div className={fieldClass}>
        <span className="text-[#7A8299]" aria-hidden="true">
          {icon}
        </span>
        {children}
      </div>
      {hint}
    </div>
  );
}

/** Sign in, create an account, or get a password-reset email. The sign-in page shows it. */
export default function AccountForm({ step, onStep, onDone, onTryDemo }: AccountFormProps) {
  const auth = useAuth();
  const id = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  const go = (next: AccountStep) => {
    onStep(next);
    setError("");
    setSent("");
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter your email address.");
    if (step !== "forgot" && password.length < 8) return setError("Use a password of at least 8 characters.");
    setBusy(true);
    try {
      if (step === "signIn") {
        await auth.signIn(email.trim(), password);
        onDone();
      } else if (step === "signUp") {
        const { needsConfirmation } = await auth.signUp(email.trim(), password, name.trim());
        if (needsConfirmation) setSent(`We sent a link to ${email.trim()}. Open it to confirm your email, then sign in.`);
        else onDone();
      } else {
        await auth.sendPasswordReset(email.trim());
        setSent(`If there's an account for ${email.trim()}, we've sent a link to choose a new password.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const strength = passwordStrength(password);

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      {sent ? (
        <p role="status" className="p-3 rounded-xl bg-success-100 text-success text-sm font-semibold">
          {sent}
        </p>
      ) : (
        <>
          {step === "signUp" && (
            <Field id={`${id}-name`} label="Your name" icon={<User className="w-[18px] h-[18px]" />}>
              <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Rosie Lee" className={inputClass} />
            </Field>
          )}
          <Field id={`${id}-email`} label="Email" icon={<Mail className="w-[18px] h-[18px]" />}>
            <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@business.com" className={inputClass} />
          </Field>
          {step !== "forgot" && (
            <Field
              id={`${id}-password`}
              label="Password"
              icon={<Lock className="w-[18px] h-[18px]" />}
              aside={
                step === "signIn" && (
                  <button type="button" onClick={() => go("forgot")} className={`text-sm ${linkClass}`}>
                    Forgot password?
                  </button>
                )
              }
              hint={
                step === "signUp" && (
                  <span className="flex items-center gap-3">
                    <span className="flex-1 flex gap-1.5" aria-hidden="true">
                      {[1, 2, 3, 4].map((n) => (
                        <span key={n} className={`flex-1 h-1 rounded-full ${n <= strength ? (strength === 1 ? "bg-warning" : "bg-coral") : "bg-line"}`} />
                      ))}
                    </span>
                    <span className="font-normal text-[13px] text-muted min-w-[86px] text-right" aria-live="polite">
                      {STRENGTH[strength]}
                    </span>
                  </span>
                )
              }
            >
              <input
                id={`${id}-password`}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={step === "signUp" ? "new-password" : "current-password"}
                placeholder={step === "signUp" ? "At least 8 characters" : ""}
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="text-[#7A8299] hover:text-ink cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
              </button>
            </Field>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {step === "signUp" && (
            <p className="text-[13px] text-muted">
              By creating an account, you agree to the{" "}
              <a href="/terms" target="_blank" className={linkClass}>
                terms of service
              </a>{" "}
              and{" "}
              <a href="/privacy" target="_blank" className={linkClass}>
                privacy policy
              </a>
              .
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-[52px] rounded-[14px] bg-accent hover:bg-accent-800 text-white text-base font-bold hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {busy ? "One moment…" : step === "signIn" ? "Sign in" : step === "signUp" ? "Create account" : "Send reset link"}
          </button>
          {onTryDemo && step !== "forgot" && (
            <>
              <div className="flex items-center gap-3.5 text-[13px] text-[#9AA1B2] before:flex-1 before:h-px before:bg-line after:flex-1 after:h-px after:bg-line">or</div>
              <button
                type="button"
                onClick={onTryDemo}
                className="h-[52px] rounded-[14px] border-[1.5px] border-input bg-white text-[15px] font-semibold text-ink hover:bg-line-soft inline-flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <Sparkles className="w-[18px] h-[18px]" aria-hidden="true" />
                Try the demo bakery instead
              </button>
            </>
          )}
        </>
      )}
      <p className="text-center text-[15px] text-muted">
        {step === "signIn" ? (
          <>
            New to Stavoz?{" "}
            <button type="button" onClick={() => go("signUp")} className={linkClass}>
              Create an account
            </button>
          </>
        ) : step === "signUp" ? (
          <>
            Already have an account?{" "}
            <button type="button" onClick={() => go("signIn")} className={linkClass}>
              Sign in
            </button>
          </>
        ) : (
          <button type="button" onClick={() => go("signIn")} className={linkClass}>
            Back to sign in
          </button>
        )}
      </p>
    </form>
  );
}
