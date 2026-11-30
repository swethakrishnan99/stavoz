// A newer Stavoz is ready (src/main.tsx hears it from the offline copy): the bar in UpdateBanner offers it.
import { useSyncExternalStore } from "react";

let apply: (() => void) | null = null;
const listeners = new Set<() => void>();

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
