import { useState } from "react";
import { CloudUpload, WifiOff } from "lucide-react";
import Modal from "../components/Modal";
import Button from "../components/Button";
import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";
import { eraseBrowserData, reloadAt } from "./browserData";

type Ask = "upload" | "offline";

/**
 * Signs out and erases everything Stavoz saved in this browser, then opens the sign-in page, so the next
 * person on this device sees nothing of it. A business that syncs is sent one last time first. If the
 * business was never uploaded, or the device is offline, it asks first. Render `dialog` where it's used.
 */
export function useSignOut() {
  const auth = useAuth();
  const { cloud, mode, business } = useInventory();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function finish() {
    if (cloud.linked && navigator.onLine) await cloud.syncNow().catch(() => {});
    cloud.disconnect();
    await auth.signOut().catch(() => {}); // erase anyway: the local session goes with the rest
    eraseBrowserData();
    reloadAt("/login");
  }

  function signOut() {
    setError("");
    if (mode === "own" && !cloud.linked) setAsk("upload");
    else if (cloud.linked && !navigator.onLine) setAsk("offline");
    else void finish();
  }

  async function uploadThenSignOut() {
    setBusy(true);
    setError("");
    try {
      await cloud.uploadThisDevice();
      await finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload. Check your connection and try again.");
      setBusy(false);
    }
  }

  const close = () => !busy && setAsk(null);
  const dialog =
    ask === "upload" ? (
      <Modal title="Upload before signing out?" subtitle={`${business.name} isn't in the cloud yet`} onClose={close}>
        <div className="px-5 py-5 flex flex-col gap-4">
          <div className="flex gap-3 p-3 rounded-xl bg-warning-100 border border-warning-border text-sm">
            <CloudUpload className="w-5 h-5 shrink-0 text-warning" aria-hidden="true" />
            <p>
              Signing out erases everything on this device. Upload <strong>{business.name}</strong> first to keep it: it'll be in your account next time you sign in, on
              any device.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button className="text-danger" onClick={() => void finish()} disabled={busy}>
              Sign out without uploading
            </Button>
            <Button variant="primary" onClick={() => void uploadThenSignOut()} disabled={busy}>
              {busy ? "Uploading…" : "Upload and sign out"}
            </Button>
          </div>
        </div>
      </Modal>
    ) : ask === "offline" ? (
      <Modal title="You're offline" subtitle="Some changes haven't reached the cloud yet" onClose={close}>
        <div className="px-5 py-5 flex flex-col gap-4">
          <div className="flex gap-3 p-3 rounded-xl bg-warning-100 border border-warning-border text-sm">
            <WifiOff className="w-5 h-5 shrink-0 text-warning" aria-hidden="true" />
            <p>Signing out erases this device's copy, including changes made since the last sync. Stay signed in until you're back online to keep them.</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button className="text-danger" onClick={() => void finish()}>
              Sign out anyway
            </Button>
            <Button variant="primary" onClick={close}>
              Stay signed in
            </Button>
          </div>
        </div>
      </Modal>
    ) : null;

  return { signOut, dialog };
}
