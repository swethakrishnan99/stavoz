// Everything Stavoz keeps in this browser: its own saved data (stocknest:…, any version), its small
// notes (stavoz.…: the plan, a pending Shopify connection) and the Supabase sign-in session (sb-…).
// The offline app files in the service worker cache aren't anyone's data.
const OURS = ["stocknest:", "stavoz.", "sb-"];

let erased = false;

/** False once the data is erased, so nothing still on screen writes it back before the reload */
export function savingAllowed() {
  return !erased;
}

/** For tests, where the page doesn't really reload */
export function allowSavingAgain() {
  erased = false;
}

/** Erases Stavoz's saved data from this browser */
export function eraseBrowserData() {
  erased = true;
  for (const store of [localStorage, sessionStorage]) {
    try {
      Object.keys(store)
        .filter((k) => OURS.some((p) => k.startsWith(p)))
        .forEach((k) => store.removeItem(k));
    } catch {
      // storage blocked: nothing saved
    }
  }
}

/** Reloads the app at a page (e.g. "/login"), so nothing from before stays in memory */
export function reloadAt(path: string) {
  window.location.replace(path);
}
