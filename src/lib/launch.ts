// The installed app opens in the window that's already open (manifest launch_handler: focus-existing).
// Chrome then hands over where it was asked to go; follow it, unless it's just the app's own start page.

interface LaunchParams {
  targetURL?: string;
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

const START = "/dashboard";

/** Where to go for a launch, or null to stay put: the start page, another site, or where you already are */
export function launchTarget(targetURL: string | undefined, here: Location | URL): { path: string; reload: boolean } | null {
  if (!targetURL) return null;
  let url: URL;
  try {
    url = new URL(targetURL);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  const path = url.pathname + url.search + url.hash;
  if (url.pathname === START && !url.search) return null; // the icon: keep the screen you were on
  if (path === here.pathname + here.search + here.hash) return null;
  // Opened from Shopify (signed ?hmac=…) or a server address: a fresh load, so start-up can deal with it
  return { path, reload: url.searchParams.has("hmac") || url.pathname.startsWith("/api/") };
}

export function handleLaunches(win: Window = window) {
  const queue = (win as Window & { launchQueue?: LaunchQueue }).launchQueue;
  if (!queue) return;
  queue.setConsumer((params) => {
    const go = launchTarget(params.targetURL, win.location);
    if (!go) return;
    if (go.reload) win.location.assign(go.path);
    else {
      win.history.pushState(null, "", go.path);
      win.dispatchEvent(new PopStateEvent("popstate"));
    }
  });
}
