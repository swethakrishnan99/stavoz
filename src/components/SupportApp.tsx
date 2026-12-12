import { useEffect, useState } from "react";
import LogoMark from "./Logo";
import SupportInbox from "./SupportInbox";
import { askForCode, signInWithCode, staffSession, whoAmI } from "../lib/staffSession";

/**
 * Stavoz Support: its own sign-in for Stavoz staff (not a shop account). Type your email, get a 6-digit code,
 * and you're in the chats for 30 days on this device.
 */
export default function SupportApp() {
  const [me, setMe] = useState<string | null | undefined>(() => (staffSession.get() ? undefined : null));

  // A saved session: check it still works
  useEffect(() => {
    if (me !== undefined) return;
    let live = true;
    void whoAmI().then((email) => live && setMe(email));
    return () => {
      live = false;
    };
  }, [me]);

  if (me)
    return (
      <SupportInbox
        onSignOut={() => {
          staffSession.clear();
          setMe(null);
        }}
      />
    );
  return (
    <main className="min-h-dvh bg-navy text-white flex flex-col items-center justify-center px-6 py-10">
      <LogoMark className="w-16 h-16" />
      <h1 className="mt-4 text-[26px] font-bold">
        Stavoz <span className="text-coral">Support</span>
      </h1>
      <div className="mt-6 w-full max-w-sm">{me === undefined ? <p className="text-center text-navy-text">Loading…</p> : <SignIn onIn={setMe} />}</div>
    </main>
  );
}

function SignIn({ onIn }: { onIn: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!sent) {
        await askForCode(email.trim());
        setSent(true);
      } else onIn(await signInWithCode(email.trim(), code));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full h-12 rounded-lg bg-white text-ink px-3.5 text-[16px] focus:outline-none focus:ring-2 focus:ring-coral";
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {!sent ? (
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
          Your email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required className={field} />
        </label>
      ) : (
        <>
          <p className="text-[15px] text-navy-text">
            If <b className="text-white">{email.trim()}</b> is a Stavoz Support email, a 6-digit code is on its way. It works for 10 minutes.
          </p>
          <label className="flex flex-col gap-1.5 text-[14px] font-semibold">
            Code from the email
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required className={`${field} tracking-[0.3em] text-center text-[20px]`} />
          </label>
        </>
      )}
      {error && <p className="text-coral-light text-[14px]">{error}</p>}
      <button type="submit" disabled={busy} className="mt-2 h-12 rounded-lg bg-accent hover:bg-accent-800 font-bold disabled:opacity-60 cursor-pointer">
        {busy ? "One moment…" : sent ? "Sign in" : "Email me a code"}
      </button>
      {sent ? (
        <button
          type="button"
          onClick={() => {
            setSent(false);
            setCode("");
            setError("");
          }}
          className="text-[14px] text-navy-text underline cursor-pointer"
        >
          Use a different email, or get a new code
        </button>
      ) : (
        <p className="text-center text-[13px] text-navy-text">For the Stavoz team only. Shop owners: open Stavoz and use Chat with us.</p>
      )}
    </form>
  );
}
