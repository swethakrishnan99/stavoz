// Talks to Stavoz's own server (worker/email.ts) about emailing purchase orders to suppliers.

export interface EmailStatus {
  configured: boolean;
  replyTo?: string | null; // where the supplier's reply goes
  left?: number; // emails left today
  unavailable?: boolean; // no server here (development)
}

async function call<T>(action: "status" | "po", body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`/api/email/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) {
    if (action === "status") return { configured: false, unavailable: true } as T;
    throw new Error("Email isn't available here.");
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const emailStatus = (businessId: string, token: string) => call<EmailStatus>("status", { businessId }, token);

export const emailPo = (businessId: string, token: string, mail: { po: number; to: string; subject: string; message: string; pdf: string; copy: boolean }) =>
  call<{ ok: true; to: string; copied: boolean; replyTo: string | null }>("po", { businessId, ...mail }, token);
