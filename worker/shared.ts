// What the Square, Shopify and QuickBooks connections share: settings, signing, matching items to products,
// and talking to the database with the service key. Runs on the server only.

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  /** secret: Supabase → Project Settings → API Keys → secret key */
  SUPABASE_SERVICE_KEY?: string;
  /** secret: Square Developer Console → your app → Credentials → Application ID */
  SQUARE_APP_ID?: string;
  /** secret: … → Credentials → Application secret */
  SQUARE_APP_SECRET?: string;
  /** secret: … → Webhooks → your subscription → Signature key */
  SQUARE_WEBHOOK_KEY?: string;
  /** "production" (default) or "sandbox" */
  SQUARE_ENV?: string;
  /** Override the webhook URL used in the signature (default: the URL Square called) */
  SQUARE_WEBHOOK_URL?: string;
  /** secret: Shopify Dev Dashboard → your app → Settings → Client ID */
  SHOPIFY_CLIENT_ID?: string;
  /** secret: … → Settings → Secret (also signs Shopify's webhooks) */
  SHOPIFY_CLIENT_SECRET?: string;
  /** secret: Intuit Developer → your app → Keys and credentials → Client ID */
  QUICKBOOKS_CLIENT_ID?: string;
  /** secret: … → Client Secret */
  QUICKBOOKS_CLIENT_SECRET?: string;
  /** "production" (default) or "sandbox" (Intuit's test companies, with the development keys) */
  QUICKBOOKS_ENV?: string;
}

// ── Signing ───────────────────────────────────────────────────────────────────────────────────

export const enc = new TextEncoder();
export const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

export async function hmac(key: string, message: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** Same length and same characters, without stopping early */
export function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const STATE_MINUTES = 15;

/** A tamper-proof note of which business is connecting, valid for 15 minutes (any short text, like a business id) */
export async function makeState(businessId: string, secret: string, now = Date.now()) {
  const body = b64url(JSON.stringify({ b: businessId, exp: now + STATE_MINUTES * 60_000 }));
  return `${body}.${b64url(await hmac(secret, body))}`;
}

export async function readState(state: string, secret: string, now = Date.now()): Promise<string | null> {
  const [body, sig] = state.split(".");
  if (!body || !sig || !same(b64url(await hmac(secret, body)), sig)) return null;
  try {
    const { b, exp } = JSON.parse(unb64url(body)) as { b: string; exp: number };
    return exp > now && typeof b === "string" ? b : null;
  } catch {
    return null;
  }
}

/** "2026-11-16T14:05:00Z" in a time zone, as the app writes times: "2026-11-16T09:05" */
export function localStamp(iso: string, timeZone = "America/Toronto") {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export interface StavozProduct {
  id: string;
  name: string;
  unit: string;
  loc: string;
  unitCost: number;
  barcode?: string;
  bundle?: { productId: string; qty: number }[]; // selling one takes each item out
  shopify?: { variant: string; item: string }; // the Shopify variant it was imported from or linked to
}

export interface SoldLine {
  uid: string;
  name: string; // item name as sold
  variation?: string;
  sku?: string;
  quantity: number;
  shopifyVariant?: string; // Shopify's variant id, when the line came from Shopify
}

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export const digits = (s: string) => s.replace(/\D/g, "");

/** A Square item's SKU matches a Stavoz SKU or barcode; otherwise the names match ("Croissant" or "Croissant, Regular") */
export function matchProduct(line: SoldLine, products: StavozProduct[]): StavozProduct | null {
  if (line.shopifyVariant) {
    const linked = products.find((p) => p.shopify?.variant === line.shopifyVariant);
    if (linked) return linked;
  }
  const sku = line.sku?.trim();
  if (sku) {
    const bySku = products.find((p) => norm(p.id) === norm(sku)) ?? (digits(sku).length >= 6 ? products.find((p) => p.barcode && digits(p.barcode) === digits(sku)) : undefined);
    if (bySku) return bySku;
  }
  const names = [line.name, line.variation && line.variation !== "Regular" ? `${line.name}, ${line.variation}` : null, line.variation ? `${line.name} ${line.variation}` : null].filter(Boolean) as string[];
  return products.find((p) => names.some((n) => norm(n) === norm(p.name))) ?? null;
}

// ── Database (Supabase REST, with the service key) and requests ──────────────────────────────

export function db(env: Env, path: string, init: RequestInit = {}) {
  const key = env.SUPABASE_SERVICE_KEY!;
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers as Record<string, string>) },
  });
}

/** The caller's role in the business, checked with their own sign-in (null if not a member) */
export async function roleOf(env: Env, request: Request, businessId: string): Promise<string | null> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token || !/^[0-9a-f-]{36}$/.test(businessId)) return null;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/my_role`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ b: businessId }),
  });
  if (!res.ok) return null;
  return ((await res.json()) as string | null) ?? null;
}

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
/** Roles that can connect and disconnect stores and tills */
export const MANAGE = ["Owner", "Manager"];

