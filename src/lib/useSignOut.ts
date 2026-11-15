import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";
import { eraseBrowserData, reloadAt } from "./browserData";

/**
 * Signs out and erases everything Stavoz saved in this browser, then opens the sign-in page, so the
 * next person on this device sees nothing of it. A business that syncs is sent one last time first; it's
 * safe in the cloud. Asks first when erasing would lose work that isn't anywhere else.
 */
export function useSignOut() {
  const auth = useAuth();
  const { cloud, mode, business } = useInventory();
  return async () => {
    const warning =
      mode === "own" && !cloud.linked
        ? `${business.name} is only on this device, not in the cloud. Signing out erases it. Download a backup first (Settings → Your data) if you need it. Sign out anyway?`
        : cloud.linked && !navigator.onLine
          ? "You're offline, so changes made since the last sync haven't reached the cloud. Signing out erases them from this device. Sign out anyway?"
          : null;
    if (warning && !window.confirm(warning)) return;

    if (cloud.linked && navigator.onLine) await cloud.syncNow().catch(() => {});
    cloud.disconnect();
    await auth.signOut().catch(() => {}); // erase anyway: the local session goes with the rest
    eraseBrowserData();
    reloadAt("/login");
  };
}
