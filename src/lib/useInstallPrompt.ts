import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Chrome and Edge fire this once the app can be installed; we keep it for the Install button
let saved: InstallPromptEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    saved = e as InstallPromptEvent;
  });
}

const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);
// iPads can say they're Macs; a Mac with a touch screen is an iPad
const isIos = () => /iphone|ipad|ipod/i.test(ua()) || (/macintosh/i.test(ua()) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
const isMacSafari = () => /macintosh/i.test(ua()) && /safari/i.test(ua()) && !/chrome|chromium|crios|edg|firefox|fxios/i.test(ua()) && !isIos();
const isDesktopFirefox = () => /firefox/i.test(ua()) && !/android|mobile/i.test(ua());

export type InstallHow = "installed" | "prompt" | "ios" | "mac-safari" | "firefox" | "menu";

/** What to tell people, for each way of installing */
export const INSTALL_STEPS: Record<InstallHow, string> = {
  installed: "Stavoz is installed on this device.",
  prompt: "Install Stavoz on this device. It opens in its own window like an app and works offline.",
  ios: "In Safari, tap Share, then Add to Home Screen.",
  "mac-safari": "In Safari, choose File, then Add to Dock. Stavoz opens from your Dock like an app.",
  firefox: "Firefox can't install apps. Open stavoz.app in Chrome or Edge and click the install icon at the right of the address bar.",
  menu: "On a computer, click the install icon at the right of the address bar in Chrome or Edge. On a phone, choose Install app or Add to Home screen in the browser's menu.",
};

/**
 * How Stavoz can be installed here, on a phone or a computer:
 * "installed" (already running as an app), "prompt" (we can show the browser's install dialog),
 * "ios" (Safari: Share → Add to Home Screen), "mac-safari" (File → Add to Dock),
 * "firefox" (can't install: use Chrome or Edge) or "menu" (use the browser's menu or address bar).
 */
export function useInstallPrompt() {
  const [event, setEvent] = useState<InstallPromptEvent | null>(saved);
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      saved = e as InstallPromptEvent;
      setEvent(saved);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const how: InstallHow = installed ? "installed" : event ? "prompt" : isIos() ? "ios" : isMacSafari() ? "mac-safari" : isDesktopFirefox() ? "firefox" : "menu";

  async function install() {
    if (!event) return false;
    await event.prompt();
    const { outcome } = await event.userChoice;
    saved = null;
    setEvent(null);
    if (outcome === "accepted") setInstalled(true);
    return outcome === "accepted";
  }

  return { how, install };
}
