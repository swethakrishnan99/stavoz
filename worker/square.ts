// Square for Stavoz: connect a Square account to a business, and turn completed Square payments
// into "Sold" stock movements. Everything that touches Square or the database's service key runs
// here, on the server; the app never sees either.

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
}

export const SQUARE_VERSION = "2026-08-19";
const SCOPES = ["MERCHANT_PROFILE_READ", "ORDERS_READ", "PAYMENTS_READ", "ITEMS_READ"];
const STATE_MINUTES = 15;
const KEEP_UNMATCHED = 20;

export const configured = (env: Env) => !!(env.SUPABASE_SERVICE_KEY && env.SQUARE_APP_ID && env.SQUARE_APP_SECRET && env.SQUARE_WEBHOOK_KEY);
const squareBase = (env: Env) => (env.SQUARE_ENV === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com");

// ── Small pure helpers (tested) ───────────────────────────────────────────────────────────────

const enc = new TextEncoder();
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

async function hmac(key: string, message: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** Same length and same characters, without stopping early */
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Square signs base64(HMAC-SHA256(key, notification URL + raw body)) */
export async function verifySquareSignature(rawBody: string, signature: string | null, key: string, url: string) {
  if (!signature) return false;
  return same(await hmac(key, url + rawBody), signature);
}

/** A tamper-proof note of which business is connecting, valid for 15 minutes */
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
}

export interface SoldLine {
  uid: string;
  name: string; // item name as sold
  variation?: string;
  sku?: string;
  quantity: number;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const digits = (s: string) => s.replace(/\D/g, "");

/** A Square item's SKU matches a Stavoz SKU or barcode; otherwise the names match ("Croissant" or "Croissant, Regular") */
export function matchProduct(line: SoldLine, products: StavozProduct[]): StavozProduct | null {
  const sku = line.sku?.trim();
  if (sku) {
    const bySku = products.find((p) => norm(p.id) === norm(sku)) ?? (digits(sku).length >= 6 ? products.find((p) => p.barcode && digits(p.barcode) === digits(sku)) : undefined);
    if (bySku) return bySku;
  }
  const names = [line.name, line.variation && line.variation !== "Regular" ? `${line.name}, ${line.variation}` : null, line.variation ? `${line.name} ${line.variation}` : null].filter(Boolean) as string[];
  return products.find((p) => names.some((n) => norm(n) === norm(p.name))) ?? null;
}

/** The stock movements a Square order makes, and the lines that match no product */
export function saleMovements(orderId: string, lines: SoldLine[], products: StavozProduct[], at: string) {
  const movements: Record<string, unknown>[] = [];
  const unmatched: { name: string; sku?: string }[] = [];
  for (const line of lines) {
    if (!(line.quantity > 0)) continue;
    const p = matchProduct(line, products);
    if (!p) {
      unmatched.push({ name: line.variation && line.variation !== "Regular" ? `${line.name}, ${line.variation}` : line.name, ...(line.sku && { sku: line.sku }) });
      continue;
    }
    const id = `sq-${orderId}-${line.uid}`.slice(0, 200);
    if (p.bundle?.length) {
      // A bundle has no stock of its own: each of its items goes out instead
      for (const item of p.bundle) {
        const c = products.find((x) => x.id === item.productId);
        if (!c) continue;
        const qty = Math.round(item.qty * line.quantity * 1000) / 1000;
        movements.push({ id: `${id}-${c.id}`.slice(0, 200), kind: "out", qty, unit: c.unit, productId: c.id, product: c.name, reason: "Sold", note: `Square sale · ${line.quantity} × ${p.name}`, loc: c.loc, who: "Square", at, unitCost: c.unitCost });
      }
      continue;
    }
    movements.push({ id, kind: "out", qty: line.quantity, unit: p.unit, productId: p.id, product: p.name, reason: "Sold", note: "Square sale", loc: p.loc, who: "Square", at, unitCost: p.unitCost });
  }
  return { movements, unmatched };
}

// ── Database (Supabase REST) ──────────────────────────────────────────────────────────────────

interface Connection {
  business_id: string;
  merchant_id: string;
  merchant_name: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  locations: Record<string, string>;
  unmatched: { name: string; sku?: string; at: string }[];
  last_sale_at: string | null;
  connected_at: string;
}

function db(env: Env, path: string, init: RequestInit = {}) {
  const key = env.SUPABASE_SERVICE_KEY!;
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers as Record<string, string>) },
  });
}

async function connectionWhere(env: Env, filter: string): Promise<Connection | null> {
  const res = await db(env, `square_connections?${filter}&select=*`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  const rows = (await res.json()) as Connection[];
  return rows[0] ?? null;
}

/** The caller's role in the business, checked with their own sign-in (null if not a member) */
async function roleOf(env: Env, request: Request, businessId: string): Promise<string | null> {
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

// ── Square API ────────────────────────────────────────────────────────────────────────────────

async function square<T>(env: Env, token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${squareBase(env)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Square-Version": SQUARE_VERSION, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`Square ${path} ${res.status}`);
  return (await res.json()) as T;
}

async function obtainToken(env: Env, body: Record<string, string>) {
  const res = await fetch(`${squareBase(env)}/oauth2/token`, {
    method: "POST",
    headers: { "Square-Version": SQUARE_VERSION, "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.SQUARE_APP_ID, client_secret: env.SQUARE_APP_SECRET, ...body }),
  });
  if (!res.ok) throw new Error(`Square token ${res.status}`);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_at: string; merchant_id: string };
}

/** An access token that's good for at least two more days (they last 30) */
async function freshToken(env: Env, conn: Connection) {
  if (new Date(conn.expires_at).getTime() - Date.now() > 2 * 86_400_000) return conn.access_token;
  const t = await obtainToken(env, { grant_type: "refresh_token", refresh_token: conn.refresh_token });
  await db(env, `square_connections?business_id=eq.${conn.business_id}`, {
    method: "PATCH",
    body: JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token ?? conn.refresh_token, expires_at: t.expires_at }),
  });
  return t.access_token;
}

// ── Requests ──────────────────────────────────────────────────────────────────────────────────

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const MANAGE = ["Owner", "Manager"];

/** POST /api/square/status { businessId } → whether Square is connected, for any team member */
async function status(env: Env, request: Request) {
  if (!configured(env)) return json({ configured: false });
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const c = await connectionWhere(env, `business_id=eq.${businessId}`);
  return json({
    configured: true,
    connected: !!c,
    ...(c && { merchantName: c.merchant_name, connectedAt: c.connected_at, lastSaleAt: c.last_sale_at, unmatched: c.unmatched }),
  });
}

/** POST /api/square/connect { businessId } → the Square page where the owner allows Stavoz in */
async function connect(env: Env, request: Request) {
  if (!configured(env)) return json({ error: "Square isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can connect Square" }, 403);
  const url = new URL(`${squareBase(env)}/oauth2/authorize`);
  url.searchParams.set("client_id", env.SQUARE_APP_ID!);
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("session", "false");
  url.searchParams.set("state", await makeState(businessId, env.SQUARE_APP_SECRET!));
  return json({ url: url.toString() });
}

/** GET /api/square/callback?code&state: Square sends the owner back here after they allow (or deny) access */
async function callback(env: Env, request: Request) {
  const url = new URL(request.url);
  const back = (result: string) => Response.redirect(`${url.origin}/settings?square=${result}`, 302);
  const businessId = await readState(url.searchParams.get("state") ?? "", env.SQUARE_APP_SECRET ?? "");
  const code = url.searchParams.get("code");
  if (!businessId || !code) return back(url.searchParams.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    const t = await obtainToken(env, { grant_type: "authorization_code", code });
    const me = await square<{ merchant: { business_name?: string } }>(env, t.access_token, "/v2/merchants/me");
    const locs = await square<{ locations?: { id: string; timezone?: string }[] }>(env, t.access_token, "/v2/locations");
    const res = await db(env, "square_connections?on_conflict=business_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        business_id: businessId,
        merchant_id: t.merchant_id,
        merchant_name: me.merchant.business_name ?? "",
        access_token: t.access_token,
        refresh_token: t.refresh_token,
        expires_at: t.expires_at,
        locations: Object.fromEntries((locs.locations ?? []).map((l) => [l.id, l.timezone ?? "America/Toronto"])),
        unmatched: [],
        connected_at: new Date().toISOString(),
      }),
    });
    if (res.status === 409) return back("taken"); // this Square account is already linked to another business
    if (!res.ok) throw new Error(`database ${res.status}`);
    return back("connected");
  } catch {
    return back("failed");
  }
}

/** POST /api/square/disconnect { businessId }: stops Stavoz reading this Square account */
async function disconnect(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can disconnect Square" }, 403);
  const c = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (c) {
    await fetch(`${squareBase(env)}/oauth2/revoke`, {
      method: "POST",
      headers: { Authorization: `Client ${env.SQUARE_APP_SECRET}`, "Square-Version": SQUARE_VERSION, "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: env.SQUARE_APP_ID, merchant_id: c.merchant_id }),
    }).catch(() => {});
    await db(env, `square_connections?business_id=eq.${businessId}`, { method: "DELETE" });
  }
  return json({ ok: true });
}

interface SquareOrder {
  id: string;
  location_id: string;
  line_items?: { uid: string; name?: string; variation_name?: string; quantity: string; catalog_object_id?: string }[];
}

/** POST /api/square/webhook: Square tells us about payments; completed ones take the items sold out of stock */
async function webhook(env: Env, request: Request) {
  if (!configured(env)) return json({ ok: false }, 503);
  const raw = await request.text();
  const ok = await verifySquareSignature(raw, request.headers.get("x-square-hmacsha256-signature"), env.SQUARE_WEBHOOK_KEY!, env.SQUARE_WEBHOOK_URL ?? request.url);
  if (!ok) return json({ error: "Bad signature" }, 401);

  const event = JSON.parse(raw) as { type: string; merchant_id: string; data?: { object?: { payment?: { status: string; order_id?: string; created_at: string } } } };
  const payment = event.data?.object?.payment;
  if (!/^payment\.(created|updated)$/.test(event.type) || payment?.status !== "COMPLETED" || !payment.order_id) return json({ ok: true });

  const conn = await connectionWhere(env, `merchant_id=eq.${encodeURIComponent(event.merchant_id)}`);
  if (!conn) return json({ ok: true }); // not linked to a business (any more)
  const token = await freshToken(env, conn);

  const { order } = await square<{ order: SquareOrder }>(env, token, `/v2/orders/${encodeURIComponent(payment.order_id)}`);
  const items = order.line_items ?? [];
  const ids = [...new Set(items.map((l) => l.catalog_object_id).filter(Boolean))] as string[];
  const skus = new Map<string, string>();
  if (ids.length) {
    const { objects = [] } = await square<{ objects?: { id: string; item_variation_data?: { sku?: string } }[] }>(env, token, "/v2/catalog/batch-retrieve", {
      method: "POST",
      body: JSON.stringify({ object_ids: ids }),
    });
    for (const o of objects) if (o.item_variation_data?.sku) skus.set(o.id, o.item_variation_data.sku);
  }
  const lines: SoldLine[] = items.map((l) => ({
    uid: l.uid,
    name: l.name ?? "",
    variation: l.variation_name,
    sku: l.catalog_object_id ? skus.get(l.catalog_object_id) : undefined,
    quantity: Number(l.quantity),
  }));

  const res = await db(env, `records?business_id=eq.${conn.business_id}&collection=eq.products&deleted=eq.false&select=id,data`);
  const products: StavozProduct[] = ((await res.json()) as { id: string; data: Omit<StavozProduct, "id"> }[]).map((r) => ({ ...r.data, id: r.id }));
  const at = localStamp(payment.created_at, conn.locations[order.location_id]);
  const { movements, unmatched } = saleMovements(order.id, lines, products, at);

  if (movements.length) {
    // One insert for the whole order: a repeated notification fails as a duplicate and changes nothing
    const ins = await db(env, "records", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(movements.map((m) => ({ business_id: conn.business_id, collection: "movements", id: m.id, data: m }))),
    });
    if (!ins.ok && ins.status !== 409) throw new Error(`database ${ins.status}`);
    if (ins.status === 409) return json({ ok: true, duplicate: true });
  }
  const seen = new Set(unmatched.map((u) => u.name));
  await db(env, `square_connections?business_id=eq.${conn.business_id}`, {
    method: "PATCH",
    body: JSON.stringify({
      last_sale_at: new Date().toISOString(),
      unmatched: [...unmatched.map((u) => ({ ...u, at })), ...conn.unmatched.filter((u) => !seen.has(u.name))].slice(0, KEEP_UNMATCHED),
    }),
  });
  return json({ ok: true, recorded: movements.length, unmatched: unmatched.length });
}

/** Everything under /api/square */
export async function handleSquare(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/square/webhook" && request.method === "POST") return await webhook(env, request);
    if (path === "/api/square/callback" && request.method === "GET") return await callback(env, request);
    if (path === "/api/square/status" && request.method === "POST") return await status(env, request);
    if (path === "/api/square/connect" && request.method === "POST") return await connect(env, request);
    if (path === "/api/square/disconnect" && request.method === "POST") return await disconnect(env, request);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    console.error("square", path, e);
    return json({ error: "Something went wrong" }, 500);
  }
}
