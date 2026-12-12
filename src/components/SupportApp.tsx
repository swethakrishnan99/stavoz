import { useState } from "react";
import LogoMark from "./Logo";
import SupportInbox from "./SupportInbox";
import { useAuth } from "../state/authContext";
import { useIsAgent } from "../lib/useIsAgent";

/** Stavoz Support: sign in, then the chats. Anyone who isn't support is told this app isn't for them. */
export default function SupportApp() {
  const auth = useAuth();
  const agent = useIsAgent();
  if (auth.status === "signedIn" && agent === true) return <SupportInbox onSignOut={() => void auth.signOut()} />;
  return (
    <main className="min-h-dvh bg-navy text-white flex flex-col items-center justify-center px-6 py-10">
      <LogoMark className="w-16 h-16" />
      <h1 className="mt-4 text-[26px] font-bold">
        Stavoz <span className="text-coral">Support</span>
      </h1>
      <div className="mt-6 w-full max-w-sm">
        {auth.status === "loading" || (auth.status === "signedIn" && agent === null) ? (
          <p className="text-center text-navy-text">Loading…</p>
        ) : auth.status === "signedIn" ? (
          <div className="text-center">
            <p className="text-navy-text">This app is for the Stavoz support team. To ask us something, open Stavoz and click Chat with us.</p>
            <div className="mt-5 flex justify-center gap-3">
              <a href="/dashboard" className="px-4 h-11 inline-flex items-center rounded-lg bg-accent font-semibold">
                Open Stavoz
              </a>
              <button type="button" onClick={() => void auth.signOut()} className="px-4 h-11 rounded-lg border border-navy-line font-semibold cursor-pointer">
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <SignIn />
        )}
      </div>
    </main>
  );
}

function SignIn() {
  const auth = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsCode = auth.status === "needsCode";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (needsCode) await auth.verifyCode(code.trim());
      else await auth.signIn(email.trim(), password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full h-12 rounded-lg bg-white text-ink px-3.5 text-[16px] focus:outline-none focus:ring-2 focus:ring-coral";
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {needsCode ? (
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
          Code from your authenticator app
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className={field} />
        </label>
      ) : (
        <>
          <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className={field} />
          </label>
        </>
      )}
      {error && <p className="text-coral-light text-[14px]">{error}</p>}
      <button type="submit" disabled={busy} className="mt-2 h-12 rounded-lg bg-accent hover:bg-accent-800 font-bold disabled:opacity-60 cursor-pointer">
        {busy ? "Signing in…" : needsCode ? "Continue" : "Sign in"}
      </button>
      <p className="text-center text-[13px] text-navy-text">Use the same email and password as Stavoz.</p>
    </form>
  );
}
