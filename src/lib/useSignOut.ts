import { useNavigate } from "react-router";
import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";

/**
 * Signs out and opens the sign-in page. A business that syncs to the cloud is sent one last time and
 * then cleared from this device, so the next person here doesn't see it (it's safe in the cloud). Offline,
 * it stays on the device instead, so unsent changes aren't lost.
 */
export function useSignOut() {
  const auth = useAuth();
  const { cloud, startOver } = useInventory();
  const navigate = useNavigate();
  return async () => {
    const clear = cloud.linked && navigator.onLine;
    if (clear) await cloud.syncNow().catch(() => {});
    cloud.disconnect();
    if (clear) startOver();
    await auth.signOut();
    navigate("/login", { replace: true });
  };
}
