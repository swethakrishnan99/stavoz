// What the Square, Shopify and QuickBooks connections share: settings, signing, matching items to products,
// and talking to the database with the service key. Runs on the server only.

export interface Env {
  /** Workers AI (wrangler.jsonc "ai"), for Ask Stavoz (worker/assistant.ts) */
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  /** Questions a day for all of Stavoz together (default 150, inside the free Workers AI allowance) */
  ASSISTANT_DAILY_CAP?: string;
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
  /** Stavoz's page on the Shopify App Store (e.g. https://apps.shopify.com/stavoz): once listed, stores install
   * from there, and the app stops asking for a store address (Shopify's rule 2.3.1) */
  SHOPIFY_INSTALL_URL?: string;
  /** secret: a restricted key (rk_live_… or rk_test_…; docs/billing.md lists its permissions), or the secret key (sk_…) */
  STRIPE_SECRET_KEY?: string;
  /** secret: Stripe → Developers → Webhooks → your endpoint → Signing secret (whsec_…) */
  STRIPE_WEBHOOK_SECRET?: string;
  /** Stripe's ids for Pro's two prices (price_…): CA$19 a month and CA$190 a year */
  STRIPE_PRICE_MONTHLY?: string;
  STRIPE_PRICE_YEARLY?: string;
  /** "on" once Stripe Tax is set up (head office address, registrations): Checkout then adds sales tax */
  STRIPE_TAX?: string;
  /** secret: Resend → API Keys (sending access), for emailing purchase orders to suppliers (worker/email.ts) */
  RESEND_API_KEY?: string;
  /** The address purchase orders come from, on a domain verified in Resend (default orders@stavoz.app) */
  EMAIL_FROM?: string;
  /** Sends alert emails (wrangler.jsonc "send_email"), to ALERT_EMAIL_TO */
  ALERT_EMAIL?: { send(message: unknown): Promise<void> };
  /** Where alerts go: a verified address in Cloudflare Email Routing (your own inbox) */
  ALERT_EMAIL_TO?: string;
  /** secret: Intuit Developer → your app → Keys and credentials → Client ID */
  QUICKBOOKS_CLIENT_ID?: string;
  /** secret: … → Client Secret */
  QUICKBOOKS_CLIENT_SECRET?: string;
  /** "production" (default) or "sandbox" (Intuit's test companies, with the development keys) */
  QUICKBOOKS_ENV?: string;
  /** The live support chat's Durable Object (wrangler.jsonc "durable_objects"; worker/support.ts) */
  SUPPORT?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  /** Team Messages: one Durable Object per business (wrangler.jsonc "durable_objects"; worker/team.ts) */
  TEAM?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  /** Who answers the support chat: emails, comma-separated (default ALERT_EMAIL_TO) */
  SUPPORT_AGENTS?: string;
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

/** A Shopify store owner or staff member using Stavoz inside the Shopify admin, from their ID token */
export interface ShopifySession {
  shop: string; // maple-bakery.myshopify.com
  userId: string; // Shopify's number for the staff member
}

/**
 * Checks an ID token the Shopify admin gave Stavoz's page (App Bridge: shopify.idToken()). It is signed
 * with the app's secret, made for this app, for one store, and lasts a minute.
 */
export async function verifyShopifyIdToken(token: string, env: Pick<Env, "SHOPIFY_CLIENT_ID" | "SHOPIFY_CLIENT_SECRET">, now = Date.now()): Promise<ShopifySession | null> {
  if (!env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) return null;
  const [header, payload, signature] = token.split(".");
  if (!header || !payload || !signature) return null;
  const expected = (await hmac(env.SHOPIFY_CLIENT_SECRET, `${header}.${payload}`)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (!same(expected, signature)) return null;
  try {
    const head = JSON.parse(unb64url(header)) as { alg?: string };
    const c = JSON.parse(unb64url(payload)) as { aud?: string; dest?: string; iss?: string; sub?: string; exp?: number; nbf?: number };
    if (head.alg !== "HS256" || c.aud !== env.SHOPIFY_CLIENT_ID) return null;
    const seconds = now / 1000;
    if (typeof c.exp !== "number" || c.exp < seconds - 5 || (typeof c.nbf === "number" && c.nbf > seconds + 5)) return null;
    const shop = /^https:\/\/([a-z0-9][a-z0-9-]*\.myshopify\.com)$/i.exec(c.dest ?? "")?.[1]?.toLowerCase();
    if (!shop || (c.iss && c.iss !== `https://${shop}/admin`)) return null;
    return { shop, userId: String(c.sub ?? "") };
  } catch {
    return null;
  }
}

/** The business a Shopify store is connected to (null if none) */
export async function businessOfShop(env: Env, shop: string): Promise<string | null> {
  const res = await db(env, `shopify_connections?shop=eq.${encodeURIComponent(shop)}&select=business_id`);
  if (!res.ok) return null;
  return ((await res.json()) as { business_id: string }[])[0]?.business_id ?? null;
}

/**
 * The caller's role in the business (null if not a member). Signed in to Stavoz: checked with their own
 * sign-in. Inside the Shopify admin: anyone Shopify lets open the app in that store, as an owner.
 */
export async function roleOf(env: Env, request: Request, businessId: string): Promise<string | null> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token || !/^[0-9a-f-]{36}$/.test(businessId)) return null;
  const shopify = await verifyShopifyIdToken(token, env);
  if (shopify) return (await businessOfShop(env, shopify.shop)) === businessId ? "Owner" : null;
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

