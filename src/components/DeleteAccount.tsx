import { useEffect, useState, type FormEvent } from "react";
import Modal from "./Modal";
import Button from "./Button";
import { useAuth } from "../state/authContext";
import { eraseBrowserData, reloadAt } from "../lib/browserData";

export const CONFIRM = "delete my account";

interface Preview {
  deletes: { id: string; name: string }[];
  leaves: { id: string; name: string }[];
}

async function call<T>(body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch("/api/account/delete", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again, or email hello@stavoz.app.");
  return data;
}

/** Deleting your Stavoz account for good: shows what goes and what stays, and asks you to type it */
export default function DeleteAccount({ onClose }: { onClose: () => void }) {
  const auth = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    auth
      .accessToken()
      .then((t) => (t ? call<Preview>({ preview: true }, t) : Promise.reject(new Error("Sign in again to continue."))))
      .then((p) => live && setPreview(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [auth]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (typed.trim().toLowerCase() !== CONFIRM) return setError(`Type "${CONFIRM}" to confirm.`);
    setBusy(true);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token) throw new Error("Sign in again to continue.");
      await call({ confirm: typed }, token);
      // Gone: nothing of it stays in this browser either
      await auth.signOut().catch(() => {});
      eraseBrowserData();
      reloadAt("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Delete your account" subtitle="This can't be undone" onClose={onClose}>
      <form onSubmit={submit} noValidate className="px-5 py-5 flex flex-col gap-4 text-sm">
        {!preview && !error && <p className="text-muted">Checking what this would delete…</p>}
        {preview && (
          <>
            {preview.deletes.length > 0 && (
              <div>
                <p className="font-semibold">Deleted for good, with everything in them:</p>
                <ul className="mt-1 list-disc pl-5">
                  {preview.deletes.map((b) => (
                    <li key={b.id}>{b.name}</li>
                  ))}
                </ul>
                <p className="mt-1 text-muted">Its products, history, orders and settings go. Anyone else on its team loses access, and any Pro plan stops.</p>
              </div>
            )}
            {preview.leaves.length > 0 && (
              <div>
                <p className="font-semibold">You'll leave, and they carry on without you:</p>
                <ul className="mt-1 list-disc pl-5">
                  {preview.leaves.map((b) => (
                    <li key={b.id}>{b.name}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-muted">Want a copy first? Close this and use Your data → Download a backup.</p>
            <label className="flex flex-col gap-2 font-semibold">
              Type "{CONFIRM}" to confirm
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                className="h-11 px-3 rounded-[10px] border border-input bg-white text-[15px] font-normal outline-none focus:border-ink"
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Keep my account
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !preview}>
            {busy ? "Deleting…" : "Delete for good"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
