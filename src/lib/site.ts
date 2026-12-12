// Stavoz runs at two addresses from the same build:
//   stavoz.app       — the home page and real businesses (sign in, cloud sync)
//   demo.stavoz.app  — only the demo bakery, with no sign-in
//   admin.stavoz.app — Stavoz Support, for Stavoz staff (index.html sends it to support.html)
// Each address keeps its own browser storage, so the demo and a real business never mix.

export const MAIN_ORIGIN = "https://stavoz.app";
export const DEMO_ORIGIN = "https://demo.stavoz.app";
/** Stavoz Support, the staff app (support.html) */
export const STAFF_APP = "https://admin.stavoz.app/support";

/** Where questions go (forwarded to the owner by Cloudflare Email Routing) */
export const SUPPORT_EMAIL = "hello@stavoz.app";

const MAIN_HOSTS = ["stavoz.app", "www.stavoz.app"];

/** demo.stavoz.app (or any demo.* address) */
export const isDemoSite = (host = window.location.hostname) => host.startsWith("demo.");

/** stavoz.app or www.stavoz.app. Elsewhere (on your computer, test addresses) the demo runs in place. */
export const isMainSite = (host = window.location.hostname) => MAIN_HOSTS.includes(host);

/** On stavoz.app, "Try the demo" opens demo.stavoz.app. Returns false where the demo should run in place. */
export function openDemoSite(): boolean {
  if (!isMainSite()) return false;
  window.location.assign(`${DEMO_ORIGIN}/dashboard`);
  return true;
}

/** From the demo, sign-up and setup happen on stavoz.app */
export function goToMainSite(path: string) {
  window.location.assign(`${MAIN_ORIGIN}${path}`);
}
