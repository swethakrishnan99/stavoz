import { useState } from "react";
import { CloudOff } from "lucide-react";
import { useInventory } from "../state/inventoryContext";

/** Says loudly when changes aren't reaching the cloud, so nobody keeps working thinking they're saved. */
export default function SyncBanner() {
  const { cloud } = useInventory();
  const [trying, setTrying] = useState(false);
  if (!cloud.linked || cloud.status !== "error") return null;
  const retry = async () => {
    setTrying(true);
    await cloud.syncNow().finally(() => setTrying(false));
  };
  return (
    <div role="alert" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-5 py-2.5 bg-danger text-white text-sm text-center">
      <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>
        <strong>Your latest changes aren't saved to the cloud.</strong> They're still on this device, so don't sign out or clear this browser.
        {cloud.error && <span className="block text-xs opacity-80">{cloud.error}</span>}
      </span>
      <button type="button" onClick={retry} disabled={trying} className="font-semibold underline underline-offset-2 cursor-pointer disabled:opacity-60">
        {trying ? "Trying…" : "Try again"}
      </button>
    </div>
  );
}
