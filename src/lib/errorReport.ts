// Tells Stavoz's server when the app hits a problem (worker/errors.ts), so it can be fixed before
// anyone has to write in. Only what went wrong and where: the server also scrubs anything personal.

declare const __RELEASE__: string;
export const RELEASE = typeof __RELEASE__ === "string" ? __RELEASE__ : "dev";

const MAX_PER_PAGE = 5;
const seen = new Set<string>();

/** Sends one report (at most 5 a page, each problem once); never throws */
export function reportError(error: unknown, where = "") {
  try {
    if (!import.meta.env.PROD) return;
    const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unknown problem");
    const message = `${where ? `${where}: ` : ""}${err.name !== "Error" ? `${err.name}: ` : ""}${err.message}`;
    // Not a problem in Stavoz: a browser extension, or the network dropping
    if (/^(ResizeObserver loop|Script error\.?$)|Failed to fetch|NetworkError|Load failed/.test(err.message)) return;
    if (seen.has(message) || seen.size >= MAX_PER_PAGE) return;
    seen.add(message);
    const body = JSON.stringify({ message, stack: err.stack, path: window.location.pathname, release: RELEASE });
    if (navigator.sendBeacon?.("/api/errors", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/errors", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    // reporting must never cause a problem of its own
  }
}

/** Catches problems nothing else caught */
export function installErrorReporting() {
  window.addEventListener("error", (e) => reportError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportError(e.reason));
}

/** For tests */
export const forgetReports = () => seen.clear();
