// A newer Stavoz is ready (src/main.tsx hears it from the offline copy): the bar in UpdateBanner offers it.
import { useSyncExternalStore } from "react";

let apply: (() => void) | null = null;
const listeners = new Set<() => void>();

/** How many loading screens are up: while one is, nothing is on screen yet, so switching versions can't be seen */
let loading = 0;
export function loadingScreenUp(up: boolean) {
  loading = Math.max(0, loading + (up ? 1 : -1));
}
/** Nothing of the app is on screen yet (only the loading logo), so a reload now goes unnoticed */
export const nothingShownYet = () => loading > 0;

/** Called once the new version is downloaded; `fn` switches to it (and reloads) */
export function updateReady(fn: () => void) {
  apply = fn;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The way to switch to the new version, or null while this is the newest */
export function useAppUpdate() {
  return useSyncExternalStore(subscribe, () => apply, () => null);
}
