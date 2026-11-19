// Stavoz inside the Shopify admin: the same app, opened at /shopify in a frame of the admin, with
// Shopify's App Bridge (window.shopify) instead of a Stavoz sign-in.

export interface AppBridge {
  idToken(): Promise<string>;
  toast?: { show(message: string, options?: { isError?: boolean; duration?: number }): void };
  config?: { shop?: string };
}

declare global {
  interface Window {
    shopify?: AppBridge;
  }
}

/** True on the /shopify page (set once, at start-up) */
let embedded = false;
export const isEmbedded = () => embedded;
export const setEmbedded = (on: boolean) => {
  embedded = on;
};

/** App Bridge, once it has loaded (it's the first script on the page, so normally straight away) */
export async function appBridge(waitMs = 10_000): Promise<AppBridge> {
  const start = Date.now();
  while (!window.shopify?.idToken) {
    if (Date.now() - start > waitMs) throw new Error("Open Stavoz from your Shopify admin (Apps → Stavoz).");
    await new Promise((r) => setTimeout(r, 50));
  }
  return window.shopify;
}

/** A fresh ID token from the Shopify admin (each lasts a minute; App Bridge makes new ones as needed) */
export const shopifyIdToken = async () => (await appBridge()).idToken();
