// Talks to Stavoz's own server (worker/quickbooks.ts) about the business's QuickBooks company.

export type Channel = "Manual" | "Shopify" | "Square" | "WooCommerce" | "Etsy";

export interface QuickBooksSettings {
  since: string;
  bills: boolean;
  channels: Channel[];
  billAccount?: string;
  incomeAccount?: string;
  refundAccount?: string;
  salesTax?: string;
  purchaseTax?: string;
  labels?: boolean; // shipping labels bought in Stavoz go as bills (missing: yes)
  shippingAccount?: string;
}

export interface QuickBooksStatus {
  configured: boolean;
  connected?: boolean;
  companyName?: string;
  sandbox?: boolean;
  connectedAt?: string;
  lastSyncAt?: string | null;
  lastError?: string | null;
  settings?: QuickBooksSettings;
  sent?: { bills: number; sales: number; refunds?: number };
  failed?: string[];
  waiting?: number;
}

export interface QuickBooksOptions {
  accounts: { id: string; name: string; type: string }[];
  taxCodes: { id: string; name: string }[];
}

type Action = "status" | "connect" | "disconnect" | "options" | "settings" | "sync";

async function call<T>(action: Action, body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`/api/quickbooks/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // No server here (for example the app running on a computer during development)
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) {
    if (action === "status") return { configured: false } as T;
    throw new Error("QuickBooks isn't available here.");
  }
  const data = (await res.json()) as T & { error?: string };
  if (res.status === 404 && action === "status") return { configured: false } as T;
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const quickbooksStatus = (businessId: string, token: string) => call<QuickBooksStatus>("status", { businessId }, token);
export const quickbooksConnectUrl = (businessId: string, token: string) => call<{ url: string }>("connect", { businessId }, token).then((r) => r.url);
export const quickbooksDisconnect = (businessId: string, token: string) => call<{ ok: true }>("disconnect", { businessId }, token);
export const quickbooksOptions = (businessId: string, token: string) => call<QuickBooksOptions>("options", { businessId }, token);
export const quickbooksSaveSettings = (businessId: string, settings: QuickBooksSettings, token: string) => call<{ settings: QuickBooksSettings }>("settings", { businessId, settings }, token).then((r) => r.settings);
export const quickbooksSync = (businessId: string, token: string) => call<{ sent: number; failed: number; waiting: number; error?: string }>("sync", { businessId }, token);

/** What came back from Intuit's page (?quickbooks=… on /settings) */
export const QUICKBOOKS_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "QuickBooks is connected. Check the accounts below, then Stavoz sends new bills and sales every hour." },
  taken: { ok: false, text: "That QuickBooks company is already connected to another Stavoz business." },
  cancelled: { ok: false, text: "QuickBooks wasn't connected: the permission page was closed or declined." },
  failed: { ok: false, text: "QuickBooks couldn't be connected. Try again in a minute." },
};
