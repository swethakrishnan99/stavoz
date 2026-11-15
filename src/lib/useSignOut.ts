import { useNavigate } from "react-router";
import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";

/** Stops syncing, signs out and opens the sign-in page. What's saved on this device stays. */
export function useSignOut() {
  const auth = useAuth();
  const { cloud } = useInventory();
  const navigate = useNavigate();
  return async () => {
    cloud.disconnect();
    await auth.signOut();
    navigate("/login", { replace: true });
  };
}
