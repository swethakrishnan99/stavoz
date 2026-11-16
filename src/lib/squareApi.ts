// Talks to Stavoz's own server (worker/square.ts) about the business's Square connection.

export interface SquareStatus {
  configured: boolean;
  connected?: boolean;
  merchantName?: string;
  connectedAt?: string;
  lastSaleAt?: string | null;
  unmatched?: { name: string; sku?: string; at: string }[];
}

async function call<T>(action: "status" | "connect" | "disconnect", businessId: string, token: string): Promise<T> {
  const res = await fetch(`/api/square/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ businessId }),
  });
  // No server here (for example the app running on a computer during development)
  if (res.status === 404 || !(res.headers.get("Content-Type") ?? "").includes("json")) {
    if (action === "status") return { configured: false } as T;
    throw new Error("Square isn't available here.");
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const squareStatus = (businessId: string, token: string) => call<SquareStatus>("status", businessId, token);
export const squareConnectUrl = (businessId: string, token: string) => call<{ url: string }>("connect", businessId, token).then((r) => r.url);
export const squareDisconnect = (businessId: string, token: string) => call<{ ok: true }>("disconnect", businessId, token);

/** What came back from Square's permission page (?square=… on /settings) */
export const SQUARE_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Square is connected. New sales will take stock out automatically." },
  cancelled: { ok: false, text: "Square wasn't connected: permission was cancelled." },
  taken: { ok: false, text: "That Square account is already connected to another Stavoz business." },
  failed: { ok: false, text: "Square couldn't be connected. Try again in a minute." },
};
