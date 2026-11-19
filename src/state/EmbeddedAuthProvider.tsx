import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AuthContext, type Auth, type AuthStatus } from "./authContext";
import { embeddedBackend, openEmbedded } from "../lib/cloud/embeddedBackend";
import { shopifyIdToken } from "../lib/embedded";
import type { CloudBackend } from "../lib/cloud/backend";

const notHere = async (): Promise<never> => {
  throw new Error("Inside Shopify, your Shopify login is your Stavoz login.");
};

/**
 * Signing in, for Stavoz inside the Shopify admin: the admin already knows who this is, so Stavoz opens
 * the store's business straight away. Passwords and two-step login belong to Shopify here.
 */
export default function EmbeddedAuthProvider({ children, idToken = shopifyIdToken, backend: injected }: { children: ReactNode; idToken?: () => Promise<string>; backend?: CloudBackend }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<Auth["user"]>(null);
  const [error, setError] = useState("");
  const backend = useMemo(() => injected ?? embeddedBackend(idToken), [injected, idToken]);

  useEffect(() => {
    let live = true;
    openEmbedded(idToken)
      .then(({ business, shop, userId }) => {
        if (!live) return;
        forgetOtherBusiness(business.id);
        setUser({ id: `shopify-${shop}-${userId}`, email: "", name: "" });
        setStatus("signedIn");
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [idToken]);

  const value = useMemo(
    (): Auth => ({
      status,
      enabled: true,
      backend,
      user,
      hasTwoStep: false,
      signUp: notHere,
      signIn: notHere,
      signOut: async () => {},
      sendPasswordReset: notHere,
      setNewPassword: notHere,
      verifyCode: notHere,
      startTwoStep: notHere,
      finishTwoStep: notHere,
      turnOffTwoStep: notHere,
      accessToken: async () => idToken().catch(() => null),
    }),
    [status, backend, user, idToken]
  );

  if (error)
    return (
      <main className="min-h-screen bg-page flex items-center justify-center p-6">
        <div role="alert" className="max-w-[480px] bg-white border border-line rounded-2xl p-6 flex flex-col gap-3">
          <h1 className="font-display text-2xl font-bold">Stavoz couldn't open your store</h1>
          <p className="text-muted">{error}</p>
          <button type="button" className="self-start h-11 px-4 rounded-[10px] bg-accent text-white font-semibold" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  // The app starts once the store's business is known, so it never opens another one saved here before
  if (status !== "signedIn") return <p className="p-6 text-muted">Opening Stavoz…</p>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Saved in this browser for another business (the store was linked to a different one since): start clean */
function forgetOtherBusiness(businessId: string) {
  try {
    const KEY = "stavoz.embeddedBusiness";
    const before = localStorage.getItem(KEY);
    if (before && before !== businessId)
      Object.keys(localStorage)
        .filter((k) => k.startsWith("stocknest:v2:"))
        .forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(KEY, businessId);
  } catch {
    // no storage: nothing saved to mix up
  }
}
