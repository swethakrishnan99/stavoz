// Talks to Stavoz's own server (worker/shopify.ts) about the business's Shopify store.
import type { ShopifyItem } from "./shopifyImport";
import type { ShopifyStep } from "../types";

export interface ShopifyStatus {
  configured: boolean;
  installUrl?: string; // Stavoz on the Shopify App Store, once listed: install from there
  connected?: boolean;
  shop?: string;
  shopName?: string;
  connectedAt?: string;
  lastOrderAt?: string | null;
  lastPushAt?: string | null;
  matched?: number;
  unmatched?: { name: string; sku?: string; at: string }[];
  missingAccess?: string[]; // permissions a newer Stavoz asks for that the store hasn't approved (reconnect to approve)
  ordersRefused?: boolean; // Shopify won't send orders: the app lacks protected customer data access
}

async function call<T>(action: "status" | "connect" | "disconnect" | "push" | "installed" | "products" | "link" | "locations" | "location" | "fulfil" | "log" | "return", body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`/api/shopify/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // No server here (for example the app running on a computer during development)
  if (res.status === 404 && action === "status") return { configured: false } as T;
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) {
    if (action === "status") return { configured: false } as T;
    throw new Error("Shopify isn't available here.");
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const shopifyStatus = (businessId: string, token: string) => call<ShopifyStatus>("status", { businessId }, token);
export const shopifyConnectUrl = (businessId: string, shop: string, token: string) => call<{ url: string }>("connect", { businessId, shop }, token).then((r) => r.url);
export const shopifyDisconnect = (businessId: string, token: string) => call<{ ok: true }>("disconnect", { businessId }, token);
export interface ShopifyLocation {
  id: string;
  name: string;
  fulfillsOnlineOrders: boolean;
}
/** The store's active locations, and which one Stavoz keeps stock at */
export const shopifyLocations = (businessId: string, token: string) => call<{ current: string; locations: ShopifyLocation[] }>("locations", { businessId }, token);
/** Keep stock at another location; Stavoz's stock is sent there straight away */
export const setShopifyLocation = (businessId: string, locationId: string, token: string) => call<{ ok: true; sent?: number }>("location", { businessId, locationId }, token);
export const shopifyProducts = (businessId: string, token: string) => call<{ items: ShopifyItem[] }>("products", { businessId }, token).then((r) => r.items);
/** Moves a store installed from the App Store (with its own business) to this business, with the code shown in Shopify */
export const shopifyLink = (businessId: string, code: string, token: string) => call<{ ok: true; shop: string }>("link", { businessId, code }, token);

/** Inside the Shopify admin: a code to type at stavoz.app, to move this store to a business there */
export async function embeddedLinkCode(idToken: string): Promise<string> {
  const res = await fetch("/api/embedded/linkCode", { method: "POST", headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" }, body: "{}" });
  const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
  if (!res.ok || !data.code) throw new Error(data.error ?? "Couldn't make a code. Try again.");
  return data.code;
}
/** Tells Shopify what happened to an order: ready for pickup (Shopify emails the customer), picked up, shipped (with tracking), or paid */
export const shopifyFulfil = (
  businessId: string,
  orderId: string,
  step: ShopifyStep,
  token: string,
  shipped: { carrier?: string; tracking?: string; url?: string; notify?: boolean; testLabel?: boolean } = {},
  number?: string
) =>
  call<{ ok: true; done: number; already?: boolean; fulfilledFirst?: boolean; withoutTracking?: boolean }>(
    "fulfil",
    {
      businessId,
      orderId,
      step,
      ...(number && { number }),
      ...(shipped.carrier && { carrier: shipped.carrier }),
      ...(shipped.tracking && { tracking: shipped.tracking }),
      ...(shipped.url && { url: shipped.url }),
      ...(shipped.notify === false && { notify: "no" }),
      ...(shipped.testLabel && { testLabel: "yes" }),
    },
    token
  );
/** One line of the Shopify activity record */
export interface ShopifyLogEntry {
  at: string;
  direction: "out" | "in";
  kind: string;
  order_name: string | null;
  what: string;
  ok: boolean;
  answer: string | null;
}
export const shopifyLog = (businessId: string, token: string, problems = false) => call<{ entries: ShopifyLogEntry[]; missing?: boolean }>("log", { businessId, ...(problems && { problems: true }) }, token);

export const shopifyPush = (businessId: string, token: string) => call<{ ok: true; sent: number; matched: number }>("push", { businessId }, token);

/** What came back from Shopify's permission page (?shopify=… on /settings) */
export const SHOPIFY_RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Shopify is connected. New orders will show up in Orders, and your store's stock now follows Stavoz." },
  taken: { ok: false, text: "That Shopify store is already connected to another Stavoz business." },
  nolocation: { ok: false, text: "Shopify was connected, but the store has no active location to keep stock at. Add one in Shopify, then connect again." },
  failed: { ok: false, text: "Shopify couldn't be connected. Try again in a minute." },
};

/** Finishes connecting after Shopify opened Stavoz (launch = that address's query). Either it's done, or here's Shopify's page. */
export const shopifyInstalled = (businessId: string, launch: string, token: string) =>
  call<{ result?: "connected" | "nolocation" | "taken"; url?: string }>("installed", { businessId, launch }, token);

/** Shopify opened Stavoz and the connection isn't finished yet (the Shopify card in Settings finishes it) */
export function hasShopifyLaunch(): boolean {
  try {
    return !!sessionStorage.getItem("stavoz.shopifyLaunch");
  } catch {
    return false;
  }
}

/** The address query Shopify opened Stavoz with (saved on start-up), taken once */
export function takeShopifyLaunch(): string | null {
  try {
    const launch = sessionStorage.getItem("stavoz.shopifyLaunch");
    sessionStorage.removeItem("stavoz.shopifyLaunch");
    return launch;
  } catch {
    return null;
  }
}

/** Send the owner to Shopify's page at most once every two minutes, so a misconfigured app can't loop */
export function shouldRetryLaunch(now = Date.now()) {
  try {
    const last = Number(sessionStorage.getItem("stavoz.shopifyRetry") ?? 0);
    if (now - last < 120_000) return false;
    sessionStorage.setItem("stavoz.shopifyRetry", String(now));
  } catch {
    // no storage: try once
  }
  return true;
}
/** Approves or declines a return the customer asked for in Shopify; Shopify emails the customer either way */
export const shopifyAnswerReturn = (businessId: string, returnId: string, answer: "approve" | "decline", token: string, note = "", number?: string, label?: { url: string; tracking?: string; trackingUrl?: string }) =>
  call<{ ok: true; labelSent?: boolean; labelProblem?: string }>("return", { businessId, returnId, answer, ...(note.trim() && { note: note.trim() }), ...(number && { number }), ...(label && { label }) }, token);

/** What refunding a return gives back, as Shopify works it out (tax and discounts included) */
export interface RefundQuote {
  items: number;
  shipping: number; // on top, if the shipping is refunded too
  currency: string;
}
export const shopifyRefundQuote = (businessId: string, returnId: string, token: string) => call<RefundQuote & { ok: true }>("return", { businessId, returnId, answer: "quote" }, token);
/** Refunds a return in Shopify (to the customer's payment, with an email) and closes it */
export const shopifyRefundReturn = (businessId: string, returnId: string, shipping: boolean, token: string, number?: string, deduct = 0) =>
  call<{ ok: true; amount: number; currency?: string; already?: boolean }>("return", { businessId, returnId, answer: "refund", shipping, number, ...(deduct > 0 && { deduct }) }, token);
