import { useEffect, useState } from "react";
import { openDemoSite } from "../lib/site";
import { Store, Sparkles } from "lucide-react";
import LogoMark, { Wordmark } from "./Logo";
import SetupBusiness from "./SetupBusiness";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { useNavigate } from "react-router";
import { useStartSetup } from "../lib/useStartSetup";
import { forgetSetupNext, setAfterSetup } from "../lib/setupNext";
import { useSignOut } from "../lib/useSignOut";
import Button from "./Button";

/** First screen on a new device: look around a sample bakery, or set up your own business. */
export default function Welcome({ startWithSetup = false }: { startWithSetup?: boolean }) {
  const { loadDemo, startOwnBusiness, cloud } = useInventory();
  const auth = useAuth();
  const [settingUp, setSettingUp] = useState(startWithSetup);
  const navigate = useNavigate();
  const { signOut, dialog: signOutDialog } = useSignOut();
  const signedIn = auth.status === "signedIn";
  const startSetup = useStartSetup();
  // Arrived at setup (after signing up, or without an account): nothing left to remember
  useEffect(() => {
    if (startWithSetup) forgetSetupNext();
    setAfterSetup(null);
  }, [startWithSetup]);

  return (
    <main className="min-h-screen bg-page flex flex-col items-center px-5 py-10">
      <div className="w-full max-w-[640px] flex flex-col gap-8">
        <div className="flex items-center gap-3">
          <LogoMark className="w-11 h-11" boxFill="#FFFFFF" boxStroke="#0F1E3D" />
          <Wordmark className="text-ink" />
        </div>

        {settingUp ? (
          <section aria-labelledby="setup-h" className="bg-card border border-line rounded-2xl p-5 sm:p-7 flex flex-col gap-5">
            <div>
              <h1 id="setup-h" className="font-display text-[28px] font-bold leading-tight">
                Set up your business
              </h1>
              <p className="text-muted mt-1">A few questions, then you can add your products. Takes about a minute.</p>
            </div>
            <SetupBusiness
              onStart={(b, then) => {
                setAfterSetup(then === "invite" ? "/settings/account" : null); // "Invite your team": the Team card next
                startOwnBusiness(b);
                if (signedIn) cloud.uploadWhenReady(); // signed in: it goes to the cloud straight away
              }}
              onCancel={() => (startWithSetup ? navigate("/") : setSettingUp(false))}
            />
          </section>
        ) : (
          <>
            <div>
              <h1 className="font-display text-[32px] sm:text-[40px] font-bold leading-tight">Know what's on your shelves.</h1>
              <p className="text-muted text-[17px] mt-2">
                Stavoz keeps count of your stock, warns you before you run out and makes reordering easy. Made for small and home businesses.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={startSetup}
                className="text-left p-5 rounded-2xl bg-navy text-white border border-navy hover:brightness-110 cursor-pointer flex flex-col gap-2"
              >
                <Store className="w-7 h-7 text-coral" aria-hidden="true" />
                <span className="text-lg font-bold">Set up my business</span>
                <span className="text-sm text-[#C5CEDF]">Start empty with your own name, categories and locations.</span>
              </button>
              <button
                type="button"
                onClick={() => openDemoSite() || loadDemo()}
                className="text-left p-5 rounded-2xl bg-card border border-line hover:bg-line-soft cursor-pointer flex flex-col gap-2"
              >
                <Sparkles className="w-7 h-7 text-accent" aria-hidden="true" />
                <span className="text-lg font-bold">Try the demo bakery</span>
                <span className="text-sm text-muted">Look around with 51 sample products and six weeks of history. You can start your own any time.</span>
              </button>
            </div>
            {signedIn && cloud.businesses && cloud.businesses.length > 0 && (
              <section aria-labelledby="yours-h" className="bg-card border border-line rounded-2xl p-5 flex flex-col gap-3">
                <h2 id="yours-h" className="font-semibold">Your businesses</h2>
                {cloud.businesses.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center gap-3">
                    <span className="flex-1 min-w-[160px]">
                      {b.name} <span className="text-muted text-sm">· {b.role}</span>
                    </span>
                    <Button variant="primary" onClick={() => cloud.joinBusiness(b.id)}>
                      Open
                    </Button>
                  </div>
                ))}
              </section>
            )}
            {auth.enabled && (
              <p className="text-sm">
                {signedIn ? (
                  <>
                    Signed in as <strong>{auth.user?.email}</strong>.{" "}
                    {cloud.businesses?.length === 0 && "Set up your business to start syncing. "}
                    <button type="button" onClick={() => void signOut()} className="font-semibold text-navy-700 hover:underline cursor-pointer">
                      Sign out
                    </button>
                  </>
                ) : (
                  <>
                    Already use Stavoz?{" "}
                    <button type="button" onClick={() => navigate("/login")} className="font-semibold text-navy-700 hover:underline cursor-pointer">
                      Sign in
                    </button>{" "}
                    or{" "}
                    <button type="button" onClick={() => navigate("/signup")} className="font-semibold text-navy-700 hover:underline cursor-pointer">
                      create an account
                    </button>
                  </>
                )}
              </p>
            )}
            <p className="text-[13px] text-muted">
              {auth.enabled ? "Without an account, your data stays on this device. Signed in, it syncs to the cloud." : "Your data stays on this device. You can download a backup from Settings at any time."}
            </p>
          </>
        )}
      </div>
      {signOutDialog}
    </main>
  );
}
