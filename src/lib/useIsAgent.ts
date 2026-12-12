import { useEffect, useState } from "react";
import { useAuth } from "../state/authContext";

const cache = new Map<string, boolean>();

/** Whether the signed-in person answers Stavoz support (the server decides); null while asking */
export function useIsAgent(): boolean | null {
  const auth = useAuth();
  const id = auth.status === "signedIn" ? (auth.user?.id ?? "") : "";
  const [answer, setAnswer] = useState<{ id: string; agent: boolean } | null>(null);
  useEffect(() => {
    if (!id || cache.has(id)) return;
    let live = true;
    void (async () => {
      const token = await Promise.resolve()
        .then(() => auth.accessToken())
        .catch(() => null);
      const res = token ? await fetch("/api/support/agent", { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => null) : null;
      const yes = !!res?.ok && !!((await res.json().catch(() => ({}))) as { agent?: boolean }).agent;
      cache.set(id, yes);
      if (live) setAnswer({ id, agent: yes });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!id) return false;
  if (cache.has(id)) return cache.get(id)!;
  return answer?.id === id ? answer.agent : null;
}
