// Talks to Stavoz's server about the business's plan (worker/billing.ts).

export interface PlanStatus {
  pro: boolean;
  source?: "shopify" | "stripe" | "manual";
  status?: "trialing" | "active" | "past_due" | "cancelled";
  interval?: "month" | "year" | null;
  periodEnd?: string | null;
  trialEndsAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  canTrial: boolean;
  payWith: "shopify" | "stripe" | null;
  owner: boolean;
  prices: { currency: string; month: number; year: number; plusTax?: boolean };
  limits: { products: number; team: number };
  /** When the free beta ends (null once it's over) */
  beta?: string | null;
}

async function call<T>(path: string, body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`/api/billing/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) throw new Error("Plans aren't available here.");
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const planStatus = (businessId: string, token: string) => call<PlanStatus>("status", { businessId }, token);
/** Stripe's payment page (or, inside Shopify, Shopify's page to approve the charge) */
export const startPro = (businessId: string, interval: "month" | "year", payWith: "shopify" | "stripe", token: string) =>
  call<{ url: string }>(payWith === "shopify" ? "shopify/subscribe" : "checkout", { businessId, interval }, token).then((r) => r.url);
/** Stripe's page to switch monthly/yearly, change the card or cancel */
export const billingPortal = (businessId: string, token: string) => call<{ url: string }>("portal", { businessId }, token).then((r) => r.url);
/** Inside Shopify: back to Free */
export const cancelShopifyPlan = (businessId: string, token: string) => call<{ ok: true }>("shopify/cancel", { businessId }, token);

/** What came back from the payment page (?billing=… on Settings → Account) */
export const BILLING_RESULTS: Record<string, { ok: boolean; text: string }> = {
  success: { ok: true, text: "Thanks! Pro is on. It can take a few seconds to show here." },
  done: { ok: true, text: "Your plan is updated." },
  cancelled: { ok: false, text: "No change: the payment page was closed." },
};
