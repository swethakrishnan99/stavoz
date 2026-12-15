// Shopify for Stavoz, both ways:
//  • Shopify → Stavoz: new web orders arrive on the Orders page to pack, cancelled ones are cancelled,
//    and orders fulfilled in Shopify take their stock out as "Sold".
//  • Stavoz → Shopify: what's available (on hand minus what open orders hold) is sent to Shopify,
//    so the store never sells what isn't there. Every 10 minutes, after each order, and on request.
// Products are matched by SKU (the Shopify variant's SKU is the Stavoz SKU, like BKD-0009) or barcode.
import { logServerError } from "./errors";
import { isPro, NEEDS_PRO } from "./plan";
import { syncShopifyPlan } from "./billing";
import { b64, db, enc, json, localStamp, makeState, matchProduct, MANAGE, norm, digits, readState, roleOf, same, type Env, type SoldLine, type StavozProduct } from "./shared";

export const SHOPIFY_API = "2026-10";
export const SCOPES = ["read_orders", "read_products", "read_inventory", "write_inventory", "read_locations", "read_merchant_managed_fulfillment_orders", "write_merchant_managed_fulfillment_orders", "write_orders", "write_fulfillments", "write_returns"];
const TOPICS = ["ORDERS_CREATE", "ORDERS_PAID", "ORDERS_CANCELLED", "ORDERS_FULFILLED", "FULFILLMENT_EVENTS_CREATE", "REFUNDS_CREATE", "RETURNS_REQUEST", "RETURNS_APPROVE", "RETURNS_DECLINE", "RETURNS_CANCEL", "RETURNS_CLOSE", "RETURNS_REOPEN", "APP_UNINSTALLED", "APP_SUBSCRIPTIONS_UPDATE"];
const KEEP_UNMATCHED = 20;
/** Raise when TOPICS changes: stores connected earlier are asked for the new webhooks on the next stock send */
const WEBHOOKS_VERSION = 6; // 5: refunds; 6: returns

export const shopifyConfigured = (env: Env) => !!(env.SUPABASE_SERVICE_KEY && env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET);

// ── Small pure helpers (tested) ───────────────────────────────────────────────────────────────

const SHOP = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;

/** "maple-bakery", "maple-bakery.myshopify.com" or an admin link → "maple-bakery.myshopify.com" */
export function shopDomain(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/^https?:\/\//, "");
  const admin = text.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  const name = admin ? admin[1] : text.split("/")[0].replace(/\.myshopify\.com$/, "");
  const shop = `${name}.myshopify.com`;
  return SHOP.test(shop) ? shop : null;
}

async function hmacHex(key: string, message: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Shopify signs the return from its permission page: hex HMAC of the other parameters, sorted */
export async function verifyCallback(params: URLSearchParams, secret: string) {
  const given = params.get("hmac");
  if (!given) return false;
  const message = [...params.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return same(await hmacHex(secret, message), given.toLowerCase());
}

/** Shopify signs each webhook: base64 HMAC-SHA256 of the raw body with the app's secret */
export async function verifyWebhook(rawBody: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return same(b64(await crypto.subtle.sign("HMAC", k, enc.encode(rawBody))), signature);
}

export interface ShopifyOrder {
  id: number | string;
  name: string; // "#1042"
  created_at: string;
  note?: string | null;
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  financial_status?: string | null; // pending, paid, partially_paid, refunded, …
  payment_gateway_names?: string[] | null;
  customer?: { first_name?: string | null; last_name?: string | null; phone?: string | null } | null;
  shipping_address?: { name?: string | null; company?: string | null; phone?: string | null; country_code?: string | null; address1?: string | null; address2?: string | null; city?: string | null; province_code?: string | null; zip?: string | null } | null;
  line_items: {
    id: number | string;
    title: string;
    variant_title?: string | null;
    variant_id?: number | string | null;
    sku?: string | null;
    quantity: number;
    price: string;
    requires_shipping?: boolean;
    discount_allocations?: { amount: string }[]; // discount codes and automatic discounts, spread over the lines
  }[];
  shipping_lines?: { title?: string | null; code?: string | null; price?: string | null; discount_allocations?: { amount: string }[] }[];
  total_price?: string | null; // what the customer paid: items after discounts, shipping and tax
  test?: boolean; // placed with a test payment (the store in test mode)
  fulfillments?: { tracking_number?: string | null; tracking_company?: string | null; tracking_url?: string | null }[];
}

export interface SaleLine {
  productId: string; // empty when nothing in Stavoz matches
  name: string;
  qty: number;
  price: number; // per unit, after any discount
  listPrice?: number; // per unit before the discount, when there was one
  uid?: string; // the line's id in Shopify, to match refunds
  returned?: number; // how many came back into stock
  refunded?: number; // how many were refunded in Shopify
}

const cents = (n: number) => Math.round(n * 100) / 100;
const sumOf = (a?: { amount: string }[]) => (a ?? []).reduce((n, d) => n + (Number(d.amount) || 0), 0);

const variantOf = (v?: string | null) => (v && v !== "Default Title" ? v : undefined);

/** How the customer pays, in plain words ("Cash on Delivery (COD)" → "Cash on delivery") */
export function paymentMethod(gateways?: string[] | null): string | undefined {
  const g = gateways?.find((x) => x && x !== "gift_card") ?? gateways?.[0];
  if (!g) return undefined;
  if (/cash on delivery|\bcod\b/i.test(g)) return "Cash on delivery";
  if (/bogus/i.test(g)) return "Test payment";
  if (g === "manual") return "Manual payment";
  if (g === "shopify_payments") return "Card";
  return g.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Paid in full (or paid and later refunded): nothing left to collect */
export const isPaid = (status?: string | null) => status === "paid" || status === "partially_refunded" || status === "refunded";

/** How the order reaches the customer: picked up (and where), or shipped (and how) */
export function shippingOf(order: Pick<ShopifyOrder, "shipping_lines" | "shipping_address">): { kind: "pickup" | "ship"; name: string; place?: string; charged?: number } | undefined {
  const line = order.shipping_lines?.[0];
  // What the customer paid for shipping, to set against what the label costs
  const charged = order.shipping_lines?.reduce((n, l) => n + (Number(l.price) || 0) - sumOf(l.discount_allocations), 0) ?? 0;
  const paid = charged > 0 ? { charged: Math.round(charged * 100) / 100 } : {};
  if (isPickup(order)) {
    const place = [line?.title, line?.code].find((x) => x && !/pick\s*-?\s*up/i.test(x));
    return { kind: "pickup", name: "Store pickup", ...(place && { place }) };
  }
  if (line?.title) return { kind: "ship", name: line.title, ...paid };
  return order.shipping_address ? { kind: "ship", name: "Shipping", ...paid } : undefined;
}

/** Whether the customer collects the order in store (Shopify's local pickup), so fulfilled means picked up */
export const isPickup = (order: Pick<ShopifyOrder, "shipping_lines" | "shipping_address">) =>
  !!order.shipping_lines?.some((l) => /pick\s*-?\s*up/i.test(`${l.title ?? ""} ${l.code ?? ""}`)) || (!order.shipping_address && !!order.shipping_lines?.length);

/** A Shopify order as a Stavoz customer order (to pack), and the items that match no product */
export function salesOrderFrom(order: ShopifyOrder, products: StavozProduct[], timeZone: string) {
  const unmatched: { name: string; sku?: string }[] = [];
  const lines: SaleLine[] = order.line_items
    .filter((l) => l.quantity > 0)
    .map((l) => {
      const sold: SoldLine = { uid: String(l.id), name: l.title, variation: variantOf(l.variant_title), sku: l.sku ?? undefined, quantity: l.quantity, ...(l.variant_id && { shopifyVariant: String(l.variant_id) }) };
      const p = matchProduct(sold, products);
      const name = sold.variation ? `${l.title}, ${sold.variation}` : l.title;
      if (!p) unmatched.push({ name, ...(l.sku && { sku: l.sku }) });
      const list = Number(l.price) || 0;
      const off = sumOf(l.discount_allocations);
      // A discount lowers what each unit actually brought in (reports and QuickBooks use this price)
      const price = off > 0 ? Math.round(((list * l.quantity - off) / l.quantity) * 10000) / 10000 : list;
      return { productId: p?.id ?? "", name: p?.name ?? name, qty: l.quantity, price, ...(off > 0 && { listPrice: list }), uid: String(l.id) };
    });
  const a = order.shipping_address;
  const person = [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(" ");
  const address = a ? [a.address1, a.address2, [a.city, a.province_code, a.zip].filter(Boolean).join(" ")].filter((x) => x && x.trim()).join(", ") : "";
  const phone = (a?.phone || order.phone || order.customer?.phone || "").trim();
  const email = (order.email || order.contact_email || "").trim();
  const shipping = shippingOf(order);
  const method = paymentMethod(order.payment_gateway_names);
  const sale = {
    id: `shopify-${order.id}`,
    number: order.name,
    channel: "Shopify",
    customer: a?.name || person || "Shopify customer",
    ...(address && { address }),
    ...(a?.address1 && {
      // The address in parts, for buying a shipping label
      shipTo: {
        name: a.name || person || "",
        ...(a.company && { company: a.company }),
        street1: a.address1,
        ...(a.address2 && { street2: a.address2 }),
        city: a.city ?? "",
        state: a.province_code ?? "",
        zip: a.zip ?? "",
        country: a.country_code || "CA",
        ...(phone && { phone }),
      },
    }),
    ...(phone && { phone }),
    ...(email && { email }),
    ...(shipping && { shipping }),
    ...((method || order.financial_status) && { payment: { ...(method && { method }), paid: isPaid(order.financial_status) } }),
    ...(order.note && { note: order.note }),
    ...(Number(order.total_price) > 0 && { customerPaid: cents(Number(order.total_price)) }),
    at: localStamp(order.created_at, timeZone),
    lines,
    status: "toPack",
    externalId: String(order.id),
    ...(order.test && { test: true }),
    events: [{ at: localStamp(order.created_at, timeZone), what: "Ordered on Shopify" }],
  };
  return { sale, unmatched };
}

/** "Sold" movements for an order shipped from Shopify: one per product, a bundle's items instead of the bundle */
export function shippedMovements(sale: { externalId?: string; number: string; customer: string; lines: SaleLine[] }, products: StavozProduct[], at: string) {
  const out = new Map<string, number>();
  for (const l of sale.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) continue;
    for (const [id, qty] of p.bundle?.length ? p.bundle.map((b) => [b.productId, b.qty * l.qty] as const) : [[p.id, l.qty] as const]) {
      out.set(id, Math.round(((out.get(id) ?? 0) + qty) * 1000) / 1000);
    }
  }
  return [...out].flatMap(([id, qty]) => {
    const p = products.find((x) => x.id === id);
    if (!p) return [];
    return [{ id: `shopify-${sale.externalId}-${id}`.slice(0, 200), kind: "out", qty, unit: p.unit, productId: id, product: p.name, reason: "Sold", note: `Order ${sale.number} · Shopify · ${sale.customer}`, loc: p.loc, who: "Shopify", at, unitCost: p.unitCost }];
  });
}

// ── Refunds made in Shopify ────────────────────────────────────────────────────────────────────

export interface ShopifyRefund {
  id: number | string;
  order_id: number | string;
  created_at?: string;
  note?: string | null;
  refund_line_items?: {
    line_item_id: number | string;
    quantity: number;
    restock_type?: string | null; // return, cancel, legacy_restock: the items go back; no_restock: they don't
    line_item?: { title?: string; variant_title?: string | null; sku?: string | null } | null;
  }[];
  transactions?: { amount: string; kind?: string; status?: string }[];
}

type RefundableSale = {
  status: string;
  number: string;
  customer: string;
  externalId?: string;
  lines: SaleLine[];
  events?: SaleEvent[];
  payment?: { method?: string; paid: boolean; refunded?: number };
  refunds?: string[];
  returns?: ReturnRecord[];
};

/**
 * What a refund in Shopify changes in Stavoz. Before it ships, refunded items come off the order (it holds
 * less stock; all refunded: cancelled). After it ships, restocked items come back into stock, except what
 * was already returned in Stavoz. The money refunded is added up on the order. Null: already recorded.
 */
export function refundChanges<T extends RefundableSale>(sale: T, refund: ShopifyRefund, products: StavozProduct[], at: string): { sale: T; movements: ReturnType<typeof shippedMovements>; restocked: number; amount: number } | null {
  const rid = String(refund.id);
  if (sale.refunds?.includes(rid)) return null; // Shopify repeats webhooks
  const amount = cents((refund.transactions ?? []).filter((t) => (!t.kind || t.kind === "refund") && (!t.status || t.status === "success")).reduce((n, t) => n + (Number(t.amount) || 0), 0));
  const open = sale.status === "toPack" || sale.status === "packed";
  const lines = sale.lines.map((l) => ({ ...l }));
  const back: { productId: string; qty: number }[] = [];
  let count = 0;
  // Items on a return the customer asked for: the shop checks them when they arrive and decides then
  const onReturn = (uid?: string) => !!uid && (sale.returns ?? []).some((x) => x.status !== "declined" && x.status !== "cancelled" && x.lines.some((l) => l.uid === uid));
  for (const r of refund.refund_line_items ?? []) {
    if (!(r.quantity > 0)) continue;
    const name = r.line_item?.title ? (variantOf(r.line_item.variant_title) ? `${r.line_item.title}, ${variantOf(r.line_item.variant_title)}` : r.line_item.title) : "";
    // Orders from before line ids were kept: match by name
    const line = lines.find((l) => l.uid === String(r.line_item_id)) ?? lines.find((l) => !l.uid && (l.name === name || l.name === r.line_item?.title));
    if (!line) continue;
    count += r.quantity;
    line.refunded = Math.min(line.qty + (line.refunded ?? 0), (line.refunded ?? 0) + r.quantity);
    if (sale.status === "cancelled") continue;
    if (open) {
      line.qty = Math.max(0, line.qty - r.quantity); // it won't ship, so it holds no stock
    } else if (r.restock_type !== "no_restock" && line.productId && !onReturn(line.uid)) {
      const qty = Math.min(r.quantity, line.qty - (line.returned ?? 0)); // already returned in Stavoz: not twice
      if (qty > 0) {
        line.returned = (line.returned ?? 0) + qty;
        back.push({ productId: line.productId, qty });
      }
    }
  }
  const restocked = back.reduce((n, b) => n + b.qty, 0);
  const movements = shippedMovements({ externalId: sale.externalId, number: sale.number, customer: sale.customer, lines: back.map((b) => ({ productId: b.productId, name: "", qty: b.qty, price: 0 })) }, products, at).map((m) => ({
    ...m,
    id: `shopify-refund-${rid}-${m.productId}`.slice(0, 200),
    kind: "in",
    reason: "Customer return",
    note: `Order ${sale.number} · refunded in Shopify`,
  }));
  const allGone = open && lines.every((l) => l.qty === 0);
  const words = [amount > 0 ? `Refunded $${amount.toFixed(2)}` : "Refund", count ? `${count} ${count === 1 ? "item" : "items"}` : "", restocked ? `${restocked} back in stock` : "", allGone ? "order cancelled" : ""].filter(Boolean).join(" · ");
  return {
    sale: {
      ...sale,
      lines: open ? lines.filter((l) => l.qty > 0 || allGone) : lines,
      ...(allGone && { status: "cancelled" }),
      ...(amount > 0 && { payment: { ...(sale.payment ?? { paid: true }), refunded: cents((sale.payment?.refunded ?? 0) + amount) } }),
      refunds: [...(sale.refunds ?? []), rid],
      events: [...(sale.events ?? []), { at, what: words, who: "Shopify" }],
    },
    movements,
    restocked,
    amount,
  };
}

export interface StockProduct extends StavozProduct {
  qty: number;
}

/** What each product can still sell: on hand minus what open orders hold. Bundles: how many can be made up. */
export function availableNow(products: StockProduct[], openSales: { lines: SaleLine[] }[]): Map<string, number> {
  const held = new Map<string, number>();
  for (const l of openSales.flatMap((s) => s.lines)) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) continue;
    for (const [id, qty] of p.bundle?.length ? p.bundle.map((b) => [b.productId, b.qty * l.qty] as const) : [[p.id, l.qty] as const]) held.set(id, (held.get(id) ?? 0) + qty);
  }
  const free = new Map(products.filter((p) => !p.bundle?.length).map((p) => [p.id, Math.max(0, Math.floor(p.qty - (held.get(p.id) ?? 0)))]));
  for (const p of products.filter((x) => x.bundle?.length)) {
    free.set(p.id, Math.min(...p.bundle!.map((b) => (b.qty > 0 ? Math.floor((free.get(b.productId) ?? 0) / b.qty) : Infinity))));
  }
  return free;
}

export interface ShopifyVariant {
  sku?: string | null;
  barcode?: string | null;
  inventoryItem: { id: string; tracked: boolean; inventoryLevel?: { quantities: { quantity: number }[] } | null };
}

export interface PushSend {
  inventoryItemId: string;
  quantity: number;
  /** Shopify's number when we looked: the change only goes through if it is still this (null: no check) */
  changeFrom: number | null;
}

const holdKey = (item: string) => `hold:${item}`;

/**
 * The Shopify stock levels to set: tracked variants that match a product and changed since the last send.
 * When Shopify's own number moved since our last send (a sale whose order hasn't reached Stavoz yet, or an edit
 * in Shopify), that item waits one round so the order can arrive first, instead of being overwritten with an older count.
 */
export function pushPlan(variants: ShopifyVariant[], products: StavozProduct[], available: Map<string, number>, lastSent: Record<string, number>) {
  const send: PushSend[] = [];
  const record: Record<string, number> = {}; // already right in Shopify: just remember it
  const holds: Record<string, number> = {}; // waiting a round, keyed hold:<item>
  let matched = 0;
  for (const v of variants) {
    if (!v.inventoryItem.tracked) continue;
    const sku = v.sku?.trim();
    const p =
      products.find((x) => x.shopify?.item === v.inventoryItem.id) ||
      (sku && products.find((x) => norm(x.id) === norm(sku))) ||
      (v.barcode && digits(v.barcode).length >= 6 && products.find((x) => x.barcode && digits(x.barcode) === digits(v.barcode!))) ||
      (sku && digits(sku).length >= 6 && products.find((x) => x.barcode && digits(x.barcode) === digits(sku)));
    if (!p || !available.has(p.id)) continue;
    matched++;
    const id = v.inventoryItem.id;
    const quantity = available.get(p.id)!;
    if (lastSent[id] === quantity) continue;
    const now = v.inventoryItem.inventoryLevel?.quantities[0]?.quantity;
    if (now === quantity) {
      record[id] = quantity;
      continue;
    }
    if (lastSent[id] !== undefined && now !== undefined && now !== lastSent[id] && lastSent[holdKey(id)] !== now) {
      holds[holdKey(id)] = now;
      continue;
    }
    send.push({ inventoryItemId: id, quantity, changeFrom: now ?? null });
  }
  return { send, matched, record, holds };
}

// ── Database ──────────────────────────────────────────────────────────────────────────────────

export interface Connection {
  link_code?: string | null;
  business_id: string;
  shop: string;
  shop_name: string;
  time_zone: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  location_id: string;
  unmatched: { name: string; sku?: string; at: string }[];
  pushed: Record<string, number>; // Shopify inventory item → available last sent
  matched: number;
  last_order_at: string | null;
  last_push_at: string | null;
  connected_at: string;
}

export async function connectionWhere(env: Env, filter: string): Promise<Connection | null> {
  const res = await db(env, `shopify_connections?${filter}&select=*`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  return ((await res.json()) as Connection[])[0] ?? null;
}

const patchConnection = (env: Env, businessId: string, changes: Partial<Connection>) =>
  db(env, `shopify_connections?business_id=eq.${businessId}`, { method: "PATCH", body: JSON.stringify(changes) });

async function recordsOf<T>(env: Env, businessId: string, collection: string): Promise<T[]> {
  const res = await db(env, `records?business_id=eq.${businessId}&collection=eq.${collection}&deleted=eq.false&select=id,data`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  return ((await res.json()) as { id: string; data: T }[]).map((r) => ({ ...r.data, id: r.id }));
}

async function recordById<T>(env: Env, businessId: string, collection: string, id: string): Promise<T | null> {
  const res = await db(env, `records?business_id=eq.${businessId}&collection=eq.${collection}&id=eq.${encodeURIComponent(id)}&deleted=eq.false&select=data`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  return ((await res.json()) as { data: T }[])[0]?.data ?? null;
}

const saveRecord = (env: Env, businessId: string, collection: string, id: string, data: unknown) =>
  db(env, `records?business_id=eq.${businessId}&collection=eq.${collection}&id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ data }) });

// ── Shopify API ───────────────────────────────────────────────────────────────────────────────

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export async function tokenRequest(env: Env, shop: string, fields: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: env.SHOPIFY_CLIENT_ID!, client_secret: env.SHOPIFY_CLIENT_SECRET!, ...fields }),
  });
  if (!res.ok) throw new Error(`Shopify token ${res.status}`);
  return (await res.json()) as Tokens;
}

const expiresAt = (t: Tokens) => new Date(Date.now() + (t.expires_in || 3600) * 1000).toISOString();

/**
 * An access token good for at least five more minutes. Tokens from the sign-in page last an hour and
 * each refresh replaces both tokens; a store in the app's own Shopify organization (no refresh token)
 * just asks for a new one with the app's keys.
 */
export async function freshToken(env: Env, conn: Connection) {
  if (new Date(conn.expires_at).getTime() - Date.now() > 5 * 60_000) return conn.access_token;
  const t = await tokenRequest(env, conn.shop, conn.refresh_token ? { grant_type: "refresh_token", refresh_token: conn.refresh_token } : { grant_type: "client_credentials" });
  const changes = { access_token: t.access_token, refresh_token: t.refresh_token ?? conn.refresh_token, expires_at: expiresAt(t) };
  await patchConnection(env, conn.business_id, changes);
  Object.assign(conn, changes);
  return t.access_token;
}

export async function gql<T>(shop: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://${shop}/admin/api/${SHOPIFY_API}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Shopify GraphQL ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (body.errors?.length || !body.data) throw new Error(`Shopify GraphQL: ${body.errors?.map((e) => e.message).join("; ") ?? "no data"}`);
  return body.data;
}

const VARIANTS = `query($after: String, $loc: ID!) {
  productVariants(first: 250, after: $after) {
    nodes { sku barcode inventoryItem { id tracked inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const SET_QUANTITIES = `mutation($input: InventorySetQuantitiesInput!, $key: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $key) {
    userErrors { code field message }
  }
}`;

const SUBSCRIBE = `mutation($topic: WebhookSubscriptionTopic!, $uri: String!) { webhookSubscriptionCreate(topic: $topic, webhookSubscription: { uri: $uri }) { userErrors { message } } }`;

/**
 * Asks Shopify for every webhook in TOPICS (one it already sends just comes back as an error, which is fine).
 * Returns whether Shopify now tells Stavoz about new orders: it refuses order webhooks until the app
 * has protected customer data access, and says so only in userErrors.
 */
async function subscribe(shop: string, token: string, uri: string) {
  for (const topic of TOPICS) {
    await gql<{ webhookSubscriptionCreate: { userErrors: { message: string }[] } }>(shop, token, SUBSCRIBE, { topic, uri })
      .then((r) => {
        const errors = r.webhookSubscriptionCreate.userErrors.filter((e) => !/taken|already/i.test(e.message));
        if (errors.length) console.error("shopify webhook", topic, errors.map((e) => e.message).join("; "));
      })
      .catch((e) => console.error("shopify webhook", topic, e));
  }
  return ordersOn(shop, token);
}

/** Whether the store has an orders/create webhook for Stavoz */
async function ordersOn(shop: string, token: string) {
  const data = await gql<{ webhookSubscriptions: { nodes: { id: string }[] } }>(shop, token, `{ webhookSubscriptions(first: 5, topics: [ORDERS_CREATE]) { nodes { id } } }`);
  return data.webhookSubscriptions.nodes.length > 0;
}

/** pushed.orders: 1 when Shopify sends new orders, 0 when it refused (shown on the Shopify card), missing when not checked yet */
export const ordersRefused = (pushed: Record<string, number> | null | undefined) => pushed?.orders === 0;

/** Stores connected before TOPICS grew: add the new webhooks, at the address the old ones use */
async function upgradeWebhooks(conn: Connection, token: string) {
  if ((conn.pushed?.webhooks ?? 1) >= WEBHOOKS_VERSION) return false;
  const data = await gql<{ webhookSubscriptions: { nodes: { uri?: string | null }[] } }>(conn.shop, token, `{ webhookSubscriptions(first: 20) { nodes { uri } } }`);
  const uri = data.webhookSubscriptions.nodes.map((n) => n.uri).find((u) => u?.endsWith("/api/shopify/webhook"));
  if (uri) await subscribe(conn.shop, token, uri);
  return true;
}

/** Sends what's available in Stavoz to the Shopify store's location. Returns how many levels were sent. */
export async function pushStock(env: Env, conn: Connection) {
  // Keeping the store's stock in line is Pro: paused on Free (nothing is sent until Pro starts)
  if (!(await isPro(env, conn.business_id))) return { sent: 0, matched: conn.matched ?? 0, paused: true };
  const token = await freshToken(env, conn);
  const upgraded = await upgradeWebhooks(conn, token).catch((e) => (console.error("shopify webhooks", e), false));
  const [products, sales] = await Promise.all([
    recordsOf<StockProduct>(env, conn.business_id, "products"),
    recordsOf<{ status: string; lines: SaleLine[] }>(env, conn.business_id, "sales"),
  ]);
  const available = availableNow(
    products,
    sales.filter((s) => s.status === "toPack" || s.status === "packed")
  );
  const variants: ShopifyVariant[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const data: { productVariants: { nodes: ShopifyVariant[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(conn.shop, token, VARIANTS, { after, loc: conn.location_id });
    variants.push(...data.productVariants.nodes);
    if (!data.productVariants.pageInfo.hasNextPage) break;
    after = data.productVariants.pageInfo.endCursor;
  }
  const { send, matched, record, holds } = pushPlan(variants, products, available, conn.pushed ?? {});
  const pushed: Record<string, number> = { ...(conn.pushed ?? {}), ...record, ...holds, ...(upgraded && { webhooks: WEBHOOKS_VERSION }) };
  let sent = 0;
  for (let i = 0; i < send.length; i += 100) {
    const chunk = send.slice(i, i + 100);
    const result: { inventorySetQuantities: { userErrors: { code?: string | null; field?: string[] | null; message: string }[] } } = await gql(conn.shop, token, SET_QUANTITIES, {
      key: crypto.randomUUID(),
      input: {
        name: "available",
        reason: "correction",
        referenceDocumentUri: "stavoz://available-stock",
        quantities: chunk.map((s) => ({ inventoryItemId: s.inventoryItemId, locationId: conn.location_id, quantity: s.quantity, changeFromQuantity: s.changeFrom })),
      },
    });
    const errors = result.inventorySetQuantities.userErrors;
    // Shopify's number moved between our look and our change (a sale just then): nothing in this batch was
    // changed, so leave it unrecorded and the next round tries again with the new number.
    if (errors.length && errors.every((e) => e.code === "CHANGE_FROM_QUANTITY_STALE")) continue;
    if (errors.length) throw new Error(`Shopify stock: ${errors.map((e) => e.message).join("; ")}`);
    for (const s of chunk) {
      pushed[s.inventoryItemId] = s.quantity;
      delete pushed[holdKey(s.inventoryItemId)];
    }
    sent += chunk.length;
  }
  await patchConnection(env, conn.business_id, { pushed, matched, last_push_at: new Date().toISOString() });
  if (sent) await logShopify(env, conn.business_id, { direction: "out", kind: "stock", what: `Stock levels for ${sent} product${sent === 1 ? "" : "s"}`, ok: true, answer: "Updated in Shopify" });
  return { sent, matched };
}

/** What each order topic from Shopify is called in the activity record */
const IN_WORDS: Record<string, string> = {
  "orders/create": "New order",
  "orders/paid": "Paid",
  "orders/cancelled": "Cancelled",
  "orders/fulfilled": "Fulfilled in Shopify",
  "fulfillment_events/create": "Parcel update",
};

/** Every connected store, every 10 minutes (also keeps the sign-in fresh) */
export async function pushAll(env: Env) {
  if (!shopifyConfigured(env)) return;
  const res = await db(env, "shopify_connections?select=*");
  if (!res.ok) return;
  for (const conn of (await res.json()) as Connection[]) {
    await pushStock(env, conn).catch(async (e) => {
      console.error("shopify push", conn.shop, e);
      await logShopify(env, conn.business_id, { direction: "out", kind: "stock", what: "Stock levels", ok: false, answer: String((e as Error).message ?? e).slice(0, 300) });
    });
  }
}

// ── Parcel updates from Shopify (Shopify follows the carrier for fulfilled orders) ──────────────

export interface FulfillmentEvent {
  order_id: number | string;
  status: string; // in_transit, out_for_delivery, attempted_delivery, delivered, failure, …
  happened_at?: string | null;
  city?: string | null;
  province?: string | null;
}

interface SaleEvent {
  at: string;
  what: string;
  who?: string;
}

/** What each Shopify parcel status says, in Stavoz's words (statuses not listed are skipped) */
export const DELIVERY_WORDS: Record<string, string> = {
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  attempted_delivery: "Delivery attempted",
  ready_for_pickup: "Ready for pickup",
  picked_up: "Picked up",
  delivered: "Delivered",
  failure: "Delivery failed",
};

/** The order with a parcel update in its history (delivered also sets when) */
export function withDeliveryUpdate<T extends { deliveredAt?: string; delivery?: string; events?: SaleEvent[] }>(sale: T, e: FulfillmentEvent, timeZone: string): T | null {
  const words = DELIVERY_WORDS[e.status];
  if (!words) return null;
  const at = localStamp(e.happened_at || new Date().toISOString(), timeZone);
  const place = [e.city, e.province].filter(Boolean).join(" ");
  const what = place ? `${words} · ${place}` : words;
  if (sale.events?.some((x) => x.what === what && x.at === at)) return null; // Shopify repeats webhooks
  if (e.status === "delivered" && sale.deliveredAt) return null; // already delivered (marked in Stavoz, which told Shopify)
  return {
    ...sale,
    delivery: words,
    ...(e.status === "delivered" && { deliveredAt: at }),
    events: [...(sale.events ?? []), { at, what, who: "Shopify" }],
  };
}

async function deliveryUpdate(env: Env, conn: Connection, e: FulfillmentEvent) {
  const id = `shopify-${e.order_id}`;
  const sale = await recordById<{ status: string; deliveredAt?: string; delivery?: string; events?: SaleEvent[] }>(env, conn.business_id, "sales", id);
  if (!sale || sale.status === "cancelled") return { ok: true };
  const updated = withDeliveryUpdate(sale, e, conn.time_zone);
  if (!updated) return { ok: true };
  await saveRecord(env, conn.business_id, "sales", id, updated);
  return { ok: true, delivery: updated.delivery };
}

// ── Requests from the app ─────────────────────────────────────────────────────────────────────

const ACCESS_SCOPES = `{ currentAppInstallation { accessScopes { handle } } }`;

/** Scopes Stavoz asks for that the store hasn't granted (a write scope also covers its read) */
export function missingScopes(granted: string[]) {
  const has = new Set(granted);
  return SCOPES.filter((s) => !has.has(s) && !(s.startsWith("read_") && has.has(s.replace("read_", "write_"))));
}

/** POST /api/shopify/status { businessId } → whether a store is connected, for any team member */
async function status(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ configured: false });
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const c = await connectionWhere(env, `business_id=eq.${businessId}`);
  // Order webhooks refused (or never checked): ask again, so once the app is given access, orders start without reconnecting
  if (c && c.pushed?.orders !== 1) {
    const on = await freshToken(env, c)
      .then((token) => subscribe(c.shop, token, `${new URL(request.url).origin}/api/shopify/webhook`))
      .catch((e) => {
      console.error("shopify orders check", e);
      return undefined;
    });
    if (on !== undefined) {
      c.pushed = { ...(c.pushed ?? {}), orders: on ? 1 : 0 };
      await patchConnection(env, c.business_id, { pushed: c.pushed }).catch(() => undefined);
    }
  }
  // Access Stavoz asks for that this store hasn't approved yet (a newer version of the app asked for more)
  const missingAccess = c
    ? await freshToken(env, c)
        .then((token) => gql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>(c.shop, token, ACCESS_SCOPES))
        .then((d) => missingScopes(d.currentAppInstallation.accessScopes.map((x) => x.handle)))
        .catch(() => [] as string[])
    : [];
  return json({
    configured: true,
    ...(/^https:\/\/apps\.shopify\.com\//.test(env.SHOPIFY_INSTALL_URL ?? "") && { installUrl: env.SHOPIFY_INSTALL_URL }),
    connected: !!c,
    ...(missingAccess.length && { missingAccess }),
    ...(c && { shop: c.shop, shopName: c.shop_name, connectedAt: c.connected_at, lastOrderAt: c.last_order_at, lastPushAt: c.last_push_at, matched: c.matched, unmatched: c.unmatched, ordersRefused: ordersRefused(c.pushed) }),
  });
}

/** POST /api/shopify/connect { businessId, shop } → Shopify's page where the owner allows Stavoz in */
async function connect(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId, shop: typed } = (await request.json()) as { businessId: string; shop: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can connect Shopify" }, 403);
  const shop = shopDomain(typed ?? "");
  if (!shop) return json({ error: "That doesn't look like a Shopify store address. It ends in .myshopify.com." }, 400);
  if (!(await isPro(env, businessId))) return json({ error: NEEDS_PRO }, 402);
  const url = new URL(`https://${shop}/admin/oauth/authorize`);
  url.searchParams.set("client_id", env.SHOPIFY_CLIENT_ID!);
  url.searchParams.set("scope", SCOPES.join(","));
  url.searchParams.set("redirect_uri", `${new URL(request.url).origin}/api/shopify/callback`);
  url.searchParams.set("state", await makeState(`${businessId} ${shop}`, env.SHOPIFY_CLIENT_SECRET!));
  return json({ url: url.toString() });
}

/** Saves a store's sign-in for a business, asks Shopify for order webhooks, and sends stock the first time */
export async function finishConnect(env: Env, origin: string, businessId: string, shop: string, t: Tokens, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<"connected" | "nolocation" | "taken"> {
  const info = await gql<{ shop: { name: string; ianaTimezone: string }; locations: { nodes: { id: string; isActive: boolean; fulfillsOnlineOrders: boolean }[] } }>(
    shop,
    t.access_token,
    `{ shop { name ianaTimezone } locations(first: 20) { nodes { id isActive fulfillsOnlineOrders } } }`
  );
  const location = info.locations.nodes.find((l) => l.isActive && l.fulfillsOnlineOrders) ?? info.locations.nodes.find((l) => l.isActive);
  if (!location) return "nolocation";
  const res = await db(env, "shopify_connections?on_conflict=business_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      business_id: businessId,
      shop,
      shop_name: info.shop.name,
      time_zone: info.shop.ianaTimezone || "America/Toronto",
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: expiresAt(t),
      location_id: location.id,
      unmatched: [],
      pushed: { webhooks: WEBHOOKS_VERSION },
      matched: 0,
      connected_at: new Date().toISOString(),
    }),
  });
  if (res.status === 409) return "taken"; // this store is already linked to another business
  if (!res.ok) throw new Error(`database ${res.status}`);
  // Remember the store on the business, so installing Stavoz again later finds the same business
  await db(env, `businesses?id=eq.${businessId}`, { method: "PATCH", body: JSON.stringify({ shopify_shop: shop }) }).catch(() => undefined);
  // Ask Shopify to tell us about orders (already asked when reconnecting: those errors don't matter)
  const on = await subscribe(shop, t.access_token, `${origin}/api/shopify/webhook`).catch(() => undefined);
  if (on !== undefined) await patchConnection(env, businessId, { pushed: { webhooks: WEBHOOKS_VERSION, orders: on ? 1 : 0 } }).catch(() => undefined);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (conn) ctx?.waitUntil(pushStock(env, conn).catch((e) => console.error("shopify first push", e)));
  return "connected";
}

/**
 * Shopify asks for a store's data to be erased (shop/redact, after uninstalling). A business that was made
 * for the store from Shopify, which nobody joined, goes completely. A business that people use outside
 * Shopify stays theirs, but its Shopify orders lose their customers' names and addresses.
 */
export async function redactShop(env: Env, shop: string) {
  await db(env, `shopify_connections?shop=eq.${shop}`, { method: "DELETE" });
  const res = await db(env, `businesses?shopify_shop=eq.${shop}&select=id,created_by`);
  const biz = res.ok ? ((await res.json()) as { id: string; created_by: string | null }[])[0] : undefined;
  if (!biz) return;
  const members = await db(env, `members?business_id=eq.${biz.id}&select=user_id&limit=1`);
  if (!biz.created_by && members.ok && !((await members.json()) as unknown[]).length) {
    await db(env, `businesses?id=eq.${biz.id}`, { method: "DELETE" });
    return;
  }
  const sales = await db(env, `records?business_id=eq.${biz.id}&collection=eq.sales&id=like.shopify-*&select=id,data`);
  for (const r of sales.ok ? ((await sales.json()) as { id: string; data: Record<string, unknown> }[]) : [])
    await saveRecord(env, biz.id, "sales", r.id, { ...r.data, customer: "Removed at the store's request", address: undefined, shipTo: undefined, phone: undefined, email: undefined });
  await db(env, `businesses?id=eq.${biz.id}`, { method: "PATCH", body: JSON.stringify({ shopify_shop: null }) });
}

/** GET /api/shopify/callback: Shopify sends the owner back here after they allow access */
async function callback(env: Env, request: Request, ctx?: { waitUntil(p: Promise<unknown>): void }) {
  const url = new URL(request.url);
  const back = (result: string) => Response.redirect(`${url.origin}/settings/apps?shopify=${result}`, 302);
  if (!shopifyConfigured(env)) return back("failed");
  const shop = url.searchParams.get("shop") ?? "";
  const code = url.searchParams.get("code");
  const note = await readState(url.searchParams.get("state") ?? "", env.SHOPIFY_CLIENT_SECRET!);
  const [businessId, stateShop] = note?.split(" ") ?? [];
  if (!code || !SHOP.test(shop) || shop !== stateShop || !(await verifyCallback(url.searchParams, env.SHOPIFY_CLIENT_SECRET!))) return back("failed");
  try {
    const t = await tokenRequest(env, shop, { code, expiring: "1" });
    const result = await finishConnect(env, url.origin, businessId, shop, t, ctx);
    if (result !== "connected") return back(result);
    return back("connected");
  } catch (e) {
    console.error("shopify callback", e);
    return back("failed");
  }
}

/**
 * POST /api/shopify/installed { businessId, launch }: Shopify opened Stavoz (launch = that address's
 * query, signed by Shopify) after installing the app its own way, so no sign-in code came to the callback.
 * For a store in the app's own Shopify organization, the app's keys get an access token directly.
 * Otherwise the answer is Shopify's permission page, as with Connect.
 */
async function installed(env: Env, request: Request, ctx?: { waitUntil(p: Promise<unknown>): void }) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId, launch } = (await request.json()) as { businessId: string; launch: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can connect Shopify" }, 403);
  const params = new URLSearchParams(launch ?? "");
  const shop = params.get("shop") ?? "";
  const age = Date.now() / 1000 - Number(params.get("timestamp") ?? 0);
  if (!SHOP.test(shop) || !(age < 15 * 60 && age > -60) || !(await verifyCallback(params, env.SHOPIFY_CLIENT_SECRET!)))
    return json({ error: "That link from Shopify has expired. Open Stavoz from Shopify again, or use Connect Shopify." }, 400);
  let tokens: Tokens;
  try {
    tokens = await tokenRequest(env, shop, { grant_type: "client_credentials" });
  } catch {
    // Not one of the app's own stores: ask the owner on Shopify's permission page
    const url = new URL(`https://${shop}/admin/oauth/authorize`);
    url.searchParams.set("client_id", env.SHOPIFY_CLIENT_ID!);
    url.searchParams.set("scope", SCOPES.join(","));
    url.searchParams.set("redirect_uri", `${new URL(request.url).origin}/api/shopify/callback`);
    url.searchParams.set("state", await makeState(`${businessId} ${shop}`, env.SHOPIFY_CLIENT_SECRET!));
    return json({ url: url.toString() });
  }
  const result = await finishConnect(env, new URL(request.url).origin, businessId, shop, { ...tokens, refresh_token: "" }, ctx);
  return json({ result });
}

/** One Shopify variant, as the app's import needs it */
export interface ShopifyItem {
  variant: string; // variant id (the number Shopify's orders use)
  item: string; // inventory item id (gid), what stock levels are set on
  product: string; // product title
  productId: string; // the Shopify product's number; variants of one product share it
  option?: string; // variant title, when the product has several
  sku?: string;
  barcode?: string;
  type?: string; // product type, used as the category
  price?: number;
  cost?: number;
  onHand: number; // at the store's location
  tracked: boolean;
  image?: string; // the variant's picture, or else the product's (small, from Shopify's CDN)
}

const PRODUCTS = `query($after: String, $loc: ID!) {
  products(first: 50, after: $after, query: "status:active OR status:draft") {
    nodes {
      legacyResourceId title productType hasOnlyDefaultVariant
      featuredMedia { preview { image { url(transform: {maxWidth: 256, maxHeight: 256, preferredContentType: JPG}) } } }
      variants(first: 100) {
        nodes {
          legacyResourceId title sku barcode price
          media(first: 1) { nodes { preview { image { url(transform: {maxWidth: 256, maxHeight: 256, preferredContentType: JPG}) } } } }
          inventoryItem { id tracked unitCost { amount } inventoryLevel(locationId: $loc) { quantities(names: ["on_hand"]) { quantity } } }
        }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface ShopifyProductNode {
  legacyResourceId: string;
  title: string;
  productType?: string | null;
  hasOnlyDefaultVariant: boolean;
  featuredMedia?: { preview?: { image?: { url: string } | null } | null } | null;
  variants: {
    nodes: {
      legacyResourceId: string;
      title: string;
      media?: { nodes: { preview?: { image?: { url: string } | null } | null }[] } | null;
      sku?: string | null;
      barcode?: string | null;
      price?: string | null;
      inventoryItem: { id: string; tracked: boolean; unitCost?: { amount: string } | null; inventoryLevel?: { quantities: { quantity: number }[] } | null };
    }[];
  };
}

/** Shopify's products as one flat list of variants */
const withImage = (image?: string) => (image ? { image } : {});
const imageOf = (m?: { preview?: { image?: { url: string } | null } | null } | null) => m?.preview?.image?.url || undefined;

/** Only pictures on Shopify's own image server go through /api/shopify/image */
export const isShopifyImage = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com";
  } catch {
    return false;
  }
};

/**
 * GET /api/shopify/image?url=…: a product picture from Shopify's image server, passed through so the app
 * can shrink it into the product's photo (the browser can't read pictures from another site directly).
 * Shopify's server only, pictures only, up to 2 MB.
 */
async function image(request: Request) {
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (!isShopifyImage(url)) return json({ error: "Only Shopify pictures" }, 400);
  const res = await fetch(url, { headers: { Accept: "image/*" } });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return json({ error: "Picture not found" }, 404);
  const body = await res.arrayBuffer();
  if (body.byteLength > 2_000_000) return json({ error: "Picture too big" }, 413);
  return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
}

export function flattenProducts(nodes: ShopifyProductNode[]): ShopifyItem[] {
  return nodes.flatMap((p) =>
    p.variants.nodes.map((v) => ({
      variant: String(v.legacyResourceId),
      item: v.inventoryItem.id,
      product: p.title.trim(),
      productId: String(p.legacyResourceId),
      ...(!p.hasOnlyDefaultVariant && v.title && v.title !== "Default Title" && { option: v.title.trim() }),
      ...(v.sku?.trim() && { sku: v.sku.trim() }),
      ...(v.barcode?.trim() && { barcode: v.barcode.trim() }),
      ...(p.productType?.trim() && { type: p.productType.trim() }),
      ...(v.price && { price: Number(v.price) }),
      ...(v.inventoryItem.unitCost?.amount && { cost: Number(v.inventoryItem.unitCost.amount) }),
      onHand: Math.max(0, v.inventoryItem.inventoryLevel?.quantities[0]?.quantity ?? 0),
      tracked: v.inventoryItem.tracked,
      ...withImage(imageOf(v.media?.nodes[0]) ?? imageOf(p.featuredMedia)),
    }))
  );
}

/** POST /api/shopify/products { businessId }: the store's products, for importing into Stavoz */
async function listProducts(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can import products" }, 403);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  const token = await freshToken(env, conn);
  const nodes: ShopifyProductNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < 40; page++) {
    const data: { products: { nodes: ShopifyProductNode[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(conn.shop, token, PRODUCTS, { after, loc: conn.location_id });
    nodes.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    after = data.products.pageInfo.endCursor;
  }
  return json({ items: flattenProducts(nodes) });
}

/** The store's active locations, and which one Stavoz keeps stock at */
export const LOCATIONS = `{ locations(first: 50) { nodes { id name fulfillsOnlineOrders } } }`; // active ones only (Shopify leaves out inactive by default)
export interface ShopifyLocation {
  id: string;
  name: string;
  fulfillsOnlineOrders: boolean;
}

/** POST /api/shopify/locations { businessId } → { current, locations }: where Stavoz sends stock, and the choices */
async function locations(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  const data = await gql<{ locations: { nodes: ShopifyLocation[] } }>(conn.shop, await freshToken(env, conn), LOCATIONS);
  return json({ current: conn.location_id, locations: data.locations.nodes });
}

/**
 * POST /api/shopify/location { businessId, locationId }: keep stock at another of the store's locations.
 * Stavoz's stock is sent there straight away; the location it used before keeps whatever it had.
 */
async function setLocation(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId, locationId } = (await request.json()) as { businessId: string; locationId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can change this" }, 403);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  const data = await gql<{ locations: { nodes: ShopifyLocation[] } }>(conn.shop, await freshToken(env, conn), LOCATIONS);
  if (!data.locations.nodes.some((l) => l.id === locationId)) return json({ error: "That location isn't active in your store" }, 400);
  if (locationId === conn.location_id) return json({ ok: true, sent: 0 });
  // What was sent before was for the old location: start afresh so every product is sent to the new one
  const pushed = { webhooks: conn.pushed?.webhooks ?? WEBHOOKS_VERSION, ...(conn.pushed?.orders !== undefined && { orders: conn.pushed.orders }) };
  const saved = await db(env, `shopify_connections?business_id=eq.${businessId}`, { method: "PATCH", body: JSON.stringify({ location_id: locationId, pushed }) });
  if (!saved.ok) throw new Error(`database ${saved.status}`);
  const result = await pushStock(env, { ...conn, location_id: locationId, pushed });
  return json({ ok: true, ...result });
}

const FULFILLMENT_ORDERS = `query($id: ID!) { order(id: $id) { test displayFulfillmentStatus fulfillments(first: 10) { id status } fulfillmentOrders(first: 10) { nodes { id status deliveryMethod { methodType } } } } }`;
const READY_FOR_PICKUP = `mutation($input: FulfillmentOrderLineItemsPreparedForPickupInput!) { fulfillmentOrderLineItemsPreparedForPickup(input: $input) { userErrors { message } } }`;
const FULFIL = `mutation($fulfillment: FulfillmentInput!) { fulfillmentCreate(fulfillment: $fulfillment) { fulfillment { id } userErrors { message } } }`;
const MARK_PAID = `mutation($input: OrderMarkAsPaidInput!) { orderMarkAsPaid(input: $input) { userErrors { message } } }`;
const DEV_STORE = `{ shop { plan { partnerDevelopment } } }`;

/** A Shopify development store (for building and testing apps): nobody can really buy there, so every order is a test */
async function devStore(shop: string, token: string): Promise<boolean> {
  try {
    return !!(await gql<{ shop: { plan: { partnerDevelopment: boolean } } }>(shop, token, DEV_STORE)).shop.plan.partnerDevelopment;
  } catch {
    return false;
  }
}
const DELIVERED = `mutation($fulfillmentEvent: FulfillmentEventInput!) { fulfillmentEventCreate(fulfillmentEvent: $fulfillmentEvent) { userErrors { message } } }`;

/** Stavoz's carrier names as Shopify knows them (Shopify makes the tracking link for the ones it knows) */
const SHOPIFY_CARRIERS: Record<string, string> = { DHL: "DHL Express" };

export type FulfilStep = "ready" | "pickedUp" | "shipped" | "delivered" | "paid";
const RECONNECT = "Stavoz needs your OK in Shopify to update orders. In Settings, Connected apps tab, Shopify: click Disconnect Shopify, then Connect Shopify again.";
const STEP_WORDS: Record<FulfilStep, string> = { ready: "Ready for pickup", pickedUp: "Picked up", shipped: "Shipped", delivered: "Delivered", paid: "Paid" };

// ── A record of what Stavoz and Shopify said to each other (Settings → Connected apps → Shopify → Activity) ──
// No customer names, addresses, emails or phone numbers: order numbers, steps, tracking and Shopify's answer.

export interface ShopifyLogEntry {
  direction: "out" | "in"; // out: Stavoz told Shopify; in: Shopify told Stavoz
  kind: string; // shipped, delivered, orders/create, stock…
  order?: string; // the order's number, like #1006
  what: string; // what was sent or received
  ok: boolean;
  answer?: string; // what Shopify said back, or why it wasn't sent
}

export const KEEP_LOG_DAYS = 30;

/** Adds a line to the record; never stops the work if the record can't be written (no table yet, say) */
export async function logShopify(env: Env, businessId: string, e: ShopifyLogEntry) {
  await db(env, "shopify_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ business_id: businessId, ...e, answer: e.answer?.slice(0, 500) ?? null, order_name: e.order ?? null, order: undefined }) }).catch(() => undefined);
}

export async function pruneShopifyLog(env: Env, now = Date.now()) {
  if (!env.SUPABASE_SERVICE_KEY) return;
  await db(env, `shopify_log?at=lt.${new Date(now - KEEP_LOG_DAYS * 86_400_000).toISOString()}`, { method: "DELETE" }).catch(() => undefined);
}

/** POST /api/shopify/log { businessId, problems? } → the last 30 days, newest first */
async function readLog(env: Env, request: Request) {
  const { businessId, problems } = (await request.json()) as { businessId: string; problems?: boolean };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const res = await db(env, `shopify_log?business_id=eq.${businessId}${problems ? "&ok=is.false" : ""}&select=at,direction,kind,order_name,what,ok,answer&order=at.desc&limit=300`);
  if (res.status === 404) return json({ entries: [], missing: true }); // the table isn't made yet
  if (!res.ok) return json({ entries: [], missing: true });
  return json({ entries: await res.json() });
}

/** Why Shopify had nothing to fulfil, in words; null when the order is simply done there already */
export function nothingToFulfil(order: { displayFulfillmentStatus?: string; fulfillmentOrders: { nodes: { status: string }[] } } | null): string | null {
  if (!order) return "Shopify couldn't find this order.";
  if (order.displayFulfillmentStatus === "FULFILLED") return null;
  const statuses = order.fulfillmentOrders.nodes.map((f) => f.status);
  if (statuses.includes("ON_HOLD")) return "Shopify has this order on hold. Release the hold in Shopify, then Try again.";
  if (statuses.includes("SCHEDULED")) return "Shopify has this order scheduled for later. Try again once it's due.";
  if (statuses.length && statuses.every((x) => x === "CANCELLED" || x === "CLOSED")) return "Shopify has closed or cancelled this order.";
  return `Shopify had nothing left to fulfil (it says ${String(order.displayFulfillmentStatus ?? "unknown").toLowerCase().replace(/_/g, " ")}).`;
}

/**
 * POST /api/shopify/fulfil { businessId, orderId, number?, step, carrier?, tracking? } → tells Shopify what happened to an order in Stavoz.
 * ready: a pickup order is packed (Shopify marks it Ready for pickup and emails the customer).
 * pickedUp: the customer has it (Shopify marks it fulfilled, without another email).
 * shipped: it left with a carrier (Shopify marks it fulfilled and emails the customer, with tracking if given).
 *   Shipped in Stavoz is always fulfilled in Shopify. A free sample label from an EasyPost test key
 *   (testLabel) sends its tracking only to test orders (a test payment, or any order on a development
 *   store); on a real order it's fulfilled without the made-up tracking and without emailing the customer.
 * delivered: the customer has the parcel (Shopify shows Delivered). If Shopify never heard it shipped,
 *   it's fulfilled first, with the tracking.
 * paid: the money came in, like cash on delivery (Shopify marks it paid).
 * Every answer is written to the Shopify activity record, and nothing is skipped without saying why.
 */
async function fulfil(env: Env, request: Request) {
  const { businessId, orderId, number, step, carrier = "", tracking = "", url = "", notify, testLabel } = (await request.json()) as {
    businessId: string;
    orderId: string;
    number?: string;
    step: FulfilStep;
    carrier?: string;
    tracking?: string;
    url?: string;
    notify?: string;
    testLabel?: string;
  };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  if (!/^\d+$/.test(String(orderId)) || !(step in STEP_WORDS)) return json({ error: "Not a Shopify order" }, 400);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  const what = `${STEP_WORDS[step]}${carrier ? ` · ${carrier}` : ""}${tracking ? ` · ${tracking}` : ""}${testLabel === "yes" ? " · test label" : ""}`;
  const log = (ok: boolean, answer: string) => logShopify(env, businessId, { direction: "out", kind: step, order: number, what, ok, answer });
  const refused = async (message: string) => (await log(false, message), json({ error: message }, 409));
  const answered = async (body: { done: number; already?: boolean; skipped?: string; fulfilledFirst?: boolean; withoutTracking?: boolean }, answer: string) => (await log(true, answer), json({ ok: true, ...body }));
  const token = await freshToken(env, conn);
  try {
    if (step === "paid") {
      const errors = (await gql<{ orderMarkAsPaid: { userErrors: { message: string }[] } }>(conn.shop, token, MARK_PAID, { input: { id: `gid://shopify/Order/${orderId}` } })).orderMarkAsPaid.userErrors;
      if (errors.some((e) => /already|fully paid/i.test(e.message))) return answered({ done: 0, already: true }, "It was already paid in Shopify");
      if (errors.length) return refused(/access|scope|permission/i.test(errors[0].message) ? RECONNECT : `Shopify said: ${errors[0].message}`);
      return answered({ done: 1 }, "Marked paid in Shopify");
    }
    type Order = { test?: boolean; displayFulfillmentStatus?: string; fulfillments: { id: string; status: string }[]; fulfillmentOrders: { nodes: { id: string; status: string; deliveryMethod?: { methodType: string } | null }[] } };
    const look = async () => (await gql<{ order: Order | null }>(conn.shop, token, FULFILLMENT_ORDERS, { id: `gid://shopify/Order/${orderId}` })).order;
    let order = await look();
    // A test label on a real order: fulfil it all the same, just without the made-up tracking or an email
    const sampleOnReal = (step === "shipped" || step === "delivered") && testLabel === "yes" && !order?.test && !(await devStore(conn.shop, token));
    const open = (order?.fulfillmentOrders.nodes ?? []).filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS");

    // Fulfils what's still open; returns Shopify's complaint, if any
    const fulfilOpen = async (targets: typeof open, tell: boolean) =>
      (
        await gql<{ fulfillmentCreate: { userErrors: { message: string }[] } }>(conn.shop, token, FULFIL, {
          fulfillment: {
            lineItemsByFulfillmentOrder: targets.map((f) => ({ fulfillmentOrderId: f.id })),
            ...((step === "shipped" || step === "delivered") && !sampleOnReal && carrier && !/own delivery/i.test(carrier) && {
                trackingInfo: { company: SHOPIFY_CARRIERS[carrier] ?? carrier, ...(tracking.trim() && { number: tracking.trim() }), ...(/^https:\/\//.test(url) && { url }) },
              }),
            notifyCustomer: tell && !sampleOnReal,
          },
        })
      ).fulfillmentCreate.userErrors;
    const complaint = (errors: { message: string }[]) => (/access|scope|permission/i.test(errors[0].message) ? RECONNECT : `Shopify said: ${errors[0].message}`);

    if (step === "delivered") {
      let fulfilledFirst = false;
      // Shopify never heard it shipped (a missed update): fulfil it first, with the tracking, then say delivered
      if (open.length) {
        const errors = await fulfilOpen(open, false);
        if (errors.length) return refused(complaint(errors));
        fulfilledFirst = true;
        order = await look();
      }
      const shipments = (order?.fulfillments ?? []).filter((f) => f.status === "SUCCESS");
      if (!shipments.length) return refused(nothingToFulfil(order) ?? "Shopify has no shipment on this order to mark delivered.");
      for (const f of shipments) {
        const errors = (await gql<{ fulfillmentEventCreate: { userErrors: { message: string }[] } }>(conn.shop, token, DELIVERED, { fulfillmentEvent: { fulfillmentId: f.id, status: "DELIVERED", happenedAt: new Date().toISOString() } }))
          .fulfillmentEventCreate.userErrors;
        if (errors.length) return refused(/access|scope|permission/i.test(errors[0].message) ? DELIVERED_RECONNECT : `Shopify said: ${errors[0].message}`);
      }
      return answered(
        { done: shipments.length, fulfilledFirst, ...(sampleOnReal && fulfilledFirst && { withoutTracking: true }) },
        fulfilledFirst ? `Fulfilled ${sampleOnReal ? "(without the test label's tracking)" : "with the tracking"}, then marked delivered in Shopify` : "Marked delivered in Shopify"
      );
    }

    const targets = step === "ready" ? open.filter((f) => f.deliveryMethod?.methodType === "PICK_UP") : open;
    if (!targets.length) {
      if (step === "ready") return answered({ done: 0, already: true }, "Nothing waiting for pickup in Shopify (already ready or done)");
      const why = nothingToFulfil(order);
      return why ? refused(why) : answered({ done: 0, already: true }, "It was already fulfilled in Shopify");
    }
    const errors =
      step === "ready"
        ? (await gql<{ fulfillmentOrderLineItemsPreparedForPickup: { userErrors: { message: string }[] } }>(conn.shop, token, READY_FOR_PICKUP, { input: { lineItemsByFulfillmentOrder: targets.map((f) => ({ fulfillmentOrderId: f.id })) } }))
            .fulfillmentOrderLineItemsPreparedForPickup.userErrors
        : await fulfilOpen(targets, step === "shipped" && notify !== "no");
    if (errors.length) return refused(complaint(errors));
    if (sampleOnReal) return answered({ done: targets.length, withoutTracking: true }, "Fulfilled in Shopify without the test label's made-up tracking, and without emailing the customer (not a test order)");
    return answered({ done: targets.length }, step === "ready" ? "Set Ready for pickup in Shopify" : step === "pickedUp" ? "Fulfilled in Shopify" : `Fulfilled in Shopify${tracking ? " with tracking" : ""}${notify !== "no" ? ", customer emailed" : ""}`);
  } catch (e) {
    // Connected before Stavoz asked for this access: Shopify refuses until the owner allows it
    if (/access denied|access scope|not approved|ACCESS_DENIED|GraphQL 403/i.test(String(e))) return refused(step === "delivered" ? DELIVERED_RECONNECT : RECONNECT);
    await log(false, `Couldn't reach Shopify: ${String((e as Error).message ?? e).slice(0, 200)}`);
    throw e;
  }
}

const DELIVERED_RECONNECT = "Shopify hasn't allowed Stavoz to mark orders delivered yet. In Settings, Connected apps tab, Shopify: click Disconnect Shopify, then Connect Shopify again and approve.";

// ── Returns customers ask for in Shopify ──────────────────────────────────────────────────────
// A return request shows on the order in Stavoz (with what's coming back and why), where the shop can
// approve or decline it. When the parcel arrives the shop checks it and decides what goes back in stock.

export type ReturnStatus = "requested" | "approved" | "declined" | "closed" | "cancelled";

/** The same as SaleReturn in the app */
export interface ReturnRecord {
  id: string;
  name?: string;
  status: ReturnStatus;
  at: string;
  lines: { uid?: string; productId: string; name: string; qty: number; reason?: string; note?: string }[];
  declineNote?: string;
  checked?: "restocked" | "keptOut";
  refunded?: number;
  refundLater?: boolean;
  label?: Record<string, unknown>; // a return label bought in Stavoz
  labelPaidBy?: "customer" | "shop";
}

export interface ShopifyReturnNode {
  id: string;
  name?: string | null;
  status: string; // REQUESTED, OPEN, DECLINED, CLOSED, CANCELED
  createdAt?: string | null;
  order?: { legacyResourceId?: string | null } | null;
  decline?: { note?: string | null } | null;
  returnLineItems: {
    nodes: {
      quantity?: number;
      customerNote?: string | null;
      returnReasonNote?: string | null;
      returnReasonDefinition?: { name?: string | null } | null;
      fulfillmentLineItem?: { lineItem?: { id: string; title?: string | null; variantTitle?: string | null } | null } | null;
    }[];
  };
}

const RETURN_STATUS: Record<string, ReturnStatus> = { REQUESTED: "requested", OPEN: "approved", DECLINED: "declined", CLOSED: "closed", CANCELED: "cancelled" };
export const RETURN_WORDS: Record<ReturnStatus, string> = { requested: "Return requested", approved: "Return approved", declined: "Return declined", closed: "Return closed", cancelled: "Return cancelled" };

/** A return in Stavoz's words, its items matched to the order's lines; null for a status Stavoz doesn't know */
export function returnFrom(node: ShopifyReturnNode, lines: SaleLine[], at: string): ReturnRecord | null {
  const status = RETURN_STATUS[node.status];
  if (!status) return null;
  const declineNote = node.decline?.note?.trim();
  return {
    id: node.id,
    ...(node.name && { name: node.name }),
    status,
    at,
    lines: node.returnLineItems.nodes.flatMap((n) => {
      const li = n.fulfillmentLineItem?.lineItem;
      const qty = Number(n.quantity) || 0;
      if (!li || qty <= 0) return [];
      const uid = li.id.split("/").pop() ?? li.id;
      const title = li.title ? (variantOf(li.variantTitle) ? `${li.title}, ${variantOf(li.variantTitle)}` : li.title) : "";
      const line = lines.find((l) => l.uid === uid) ?? lines.find((l) => !l.uid && (l.name === title || l.name === li.title));
      const reason = n.returnReasonDefinition?.name?.trim();
      const note = [...new Set([n.returnReasonNote, n.customerNote].map((x) => x?.trim()).filter((x): x is string => !!x))].join(" · ");
      return [{ uid, productId: line?.productId ?? "", name: line?.name || title || "Item", qty, ...(reason && { reason }), ...(note && { note }) }];
    }),
    ...(declineNote && { declineNote }),
  };
}

/** How a return reads in the order's history */
export function returnWords(ret: ReturnRecord) {
  if (ret.status !== "requested") return RETURN_WORDS[ret.status];
  const count = ret.lines.reduce((n, l) => n + l.qty, 0);
  const reasons = [...new Set(ret.lines.flatMap((l) => (l.reason ? [l.reason] : [])))];
  return [RETURN_WORDS.requested, `${count} ${count === 1 ? "item" : "items"}`, ...reasons].join(" · ");
}

/** The order with the return added or brought up to date, and a line in its history; null when nothing changed */
export function withReturn<T extends { returns?: ReturnRecord[]; events?: SaleEvent[] }>(sale: T, ret: ReturnRecord, at: string): T | null {
  const list = sale.returns ?? [];
  const old = list.find((r) => r.id === ret.id);
  // Shopify repeats webhooks, and a change made in Stavoz comes back from Shopify too: recorded already
  if (old && old.status === ret.status) return null;
  const merged: ReturnRecord = { ...ret, at: old?.at ?? ret.at, ...(old?.checked && { checked: old.checked }), ...(old?.refunded !== undefined && { refunded: old.refunded }), ...(old?.refundLater && { refundLater: true }), ...(old?.label && { label: old.label, ...(old.labelPaidBy && { labelPaidBy: old.labelPaidBy }) }) };
  return {
    ...sale,
    returns: old ? list.map((r) => (r.id === ret.id ? merged : r)) : [...list, merged],
    events: [...(sale.events ?? []), { at, what: returnWords(ret), who: "Shopify" }],
  };
}

const RETURN_QUERY = `query($id: ID!) { return(id: $id) {
  id name status createdAt order { legacyResourceId } decline { note }
  returnLineItems(first: 50) { nodes { quantity customerNote ... on ReturnLineItem { returnReasonNote returnReasonDefinition { name } fulfillmentLineItem { lineItem { id title variantTitle } } } } }
} }`;

/** returns/* webhooks: Shopify sends the return's id; its items and reasons are read from Shopify */
async function returnUpdate(env: Env, conn: Connection, body: Record<string, unknown>, topic: string) {
  const gid = typeof body.admin_graphql_api_id === "string" ? body.admin_graphql_api_id : body.id ? `gid://shopify/Return/${body.id}` : "";
  if (!gid) return { ok: true };
  let node: ShopifyReturnNode | null;
  try {
    node = (await gql<{ return: ShopifyReturnNode | null }>(conn.shop, await freshToken(env, conn), RETURN_QUERY, { id: gid })).return;
  } catch (e) {
    const denied = /access denied|access scope|not approved|ACCESS_DENIED|GraphQL 403/i.test(String(e));
    await logShopify(env, conn.business_id, { direction: "in", kind: topic, what: "Return", ok: false, answer: denied ? RETURNS_RECONNECT : String((e as Error).message ?? e).slice(0, 300) });
    return { ok: true };
  }
  const orderId = node?.order?.legacyResourceId ?? (body.order as { id?: number | string } | undefined)?.id;
  if (!node || !orderId) return { ok: true };
  const id = `shopify-${orderId}`;
  const sale = await recordById<{ number: string; lines: SaleLine[]; returns?: ReturnRecord[]; events?: SaleEvent[] }>(env, conn.business_id, "sales", id);
  if (!sale) return { ok: true };
  const ret = returnFrom(node, sale.lines, localStamp(node.createdAt || new Date().toISOString(), conn.time_zone));
  if (!ret) return { ok: true };
  const updated = withReturn(sale, ret, localStamp(new Date().toISOString(), conn.time_zone));
  await logShopify(env, conn.business_id, { direction: "in", kind: topic, order: sale.number, what: returnWords(ret), ok: true });
  if (!updated) return { ok: true, duplicate: true };
  await saveRecord(env, conn.business_id, "sales", id, updated);
  return { ok: true, status: ret.status };
}

const RETURNS_RECONNECT = "Shopify hasn't allowed Stavoz to see and answer returns yet. In Settings, Connected apps tab, Shopify: click Disconnect Shopify, then Connect Shopify again and approve.";
const APPROVE_RETURN = `mutation($input: ReturnApproveRequestInput!) { returnApproveRequest(input: $input) { return { id status } userErrors { message } } }`;
const DECLINE_RETURN = `mutation($input: ReturnDeclineRequestInput!) { returnDeclineRequest(input: $input) { return { id status } userErrors { message } } }`;

const ITEMS_OF_RETURN = `query($id: ID!) { return(id: $id) { status returnLineItems(first: 50) { nodes { id quantity } } } }`;
const MONEY = `presentmentMoney { amount currencyCode }`;
const OUTCOME = `financialTransfer { ... on RefundReturnOutcome { amount { ${MONEY} } suggestedTransactions { amountSet { ${MONEY} } parentTransaction { id } } } }`;
const SUGGESTED_REFUND = `query($id: ID!, $lines: [SuggestedOutcomeReturnLineItemInput!]!) { return(id: $id) {
  withShipping: suggestedFinancialOutcome(returnLineItems: $lines, exchangeLineItems: [], refundShipping: { fullRefund: true }) { ${OUTCOME} }
  itemsOnly: suggestedFinancialOutcome(returnLineItems: $lines, exchangeLineItems: [], refundShipping: { fullRefund: false }) { ${OUTCOME} }
} }`;
const REVERSE_ORDERS = `query($id: ID!) { return(id: $id) { reverseFulfillmentOrders(first: 5) { nodes { id } } } }`;
const SEND_RETURN_LABEL = `mutation($rfo: ID!, $label: ReverseDeliveryLabelInput, $tracking: ReverseDeliveryTrackingInput) {
  reverseDeliveryCreateWithShipping(reverseFulfillmentOrderId: $rfo, reverseDeliveryLineItems: [], labelInput: $label, trackingInput: $tracking, notifyCustomer: true) { reverseDelivery { id } userErrors { message } }
}`;
const PROCESS_RETURN = `mutation($input: ReturnProcessInput!) { returnProcess(input: $input) { return { id status } userErrors { message } } }`;
const CLOSE_RETURN = `mutation($id: ID!) { returnClose(id: $id) { return { id status } userErrors { message } } }`;

type Money = { amount: string; currencyCode: string };
interface Outcome {
  financialTransfer?: { amount?: { presentmentMoney: Money }; suggestedTransactions?: { amountSet: { presentmentMoney: Money }; parentTransaction?: { id: string } | null }[] } | null;
}
const amountOf = (o: Outcome) => Number(o.financialTransfer?.amount?.presentmentMoney.amount ?? 0);

/** What refunding a return gives back, worked out by Shopify (tax and discounts included): the items, and the shipping on top */
export function refundQuote(withShipping: Outcome, itemsOnly: Outcome) {
  const items = amountOf(itemsOnly);
  const all = amountOf(withShipping);
  const currency = withShipping.financialTransfer?.amount?.presentmentMoney.currencyCode ?? itemsOnly.financialTransfer?.amount?.presentmentMoney.currencyCode ?? "";
  return { items, shipping: Math.max(0, Math.round((all - items) * 100) / 100), currency };
}

/**
 * The money to send back, on the payments the customer made (as Shopify suggests), less what the customer
 * pays for their return label (taken off the last payments first, never below nothing)
 */
export function refundTransactions(o: Outcome, deduct = 0) {
  const list = (o.financialTransfer?.suggestedTransactions ?? []).flatMap((t) =>
    t.parentTransaction?.id && Number(t.amountSet.presentmentMoney.amount) > 0 ? [{ parentId: t.parentTransaction.id, amount: Number(t.amountSet.presentmentMoney.amount), currencyCode: t.amountSet.presentmentMoney.currencyCode }] : []
  );
  let left = Math.max(0, Math.round(deduct * 100) / 100);
  for (let i = list.length - 1; i >= 0 && left > 0; i--) {
    const off = Math.min(list[i].amount, left);
    list[i].amount = Math.round((list[i].amount - off) * 100) / 100;
    left = Math.round((left - off) * 100) / 100;
  }
  return list.filter((t) => t.amount > 0).map((t) => ({ parentId: t.parentId, transactionAmount: { amount: t.amount.toFixed(2), currencyCode: t.currencyCode } }));
}

/** Gives the customer the return label bought in Stavoz: Shopify emails it with the return's instructions */
async function sendReturnLabel(shop: string, token: string, returnId: string, label: { url: string; tracking?: string; trackingUrl?: string }) {
  const rfo = (await gql<{ return: { reverseFulfillmentOrders: { nodes: { id: string }[] } } | null }>(shop, token, REVERSE_ORDERS, { id: returnId })).return?.reverseFulfillmentOrders.nodes[0]?.id;
  if (!rfo) return "Shopify hasn't opened the return for shipping yet.";
  const sent = (
    await gql<{ reverseDeliveryCreateWithShipping: { userErrors: { message: string }[] } }>(shop, token, SEND_RETURN_LABEL, {
      rfo,
      label: { fileUrl: label.url },
      ...(label.tracking && { tracking: { number: label.tracking, ...(label.trackingUrl && { url: label.trackingUrl }) } }),
    })
  ).reverseDeliveryCreateWithShipping;
  return sent.userErrors[0]?.message ?? "";
}

/** The return's items and Shopify's suggested refund for them, with and without the shipping */
async function suggestRefund(shop: string, token: string, returnId: string) {
  const ret = (await gql<{ return: { status: string; returnLineItems: { nodes: { id: string; quantity: number }[] } } | null }>(shop, token, ITEMS_OF_RETURN, { id: returnId })).return;
  if (!ret) throw new Error("Shopify can't find this return any more.");
  const lines = ret.returnLineItems.nodes.filter((n) => n.quantity > 0).map((n) => ({ id: n.id, quantity: n.quantity }));
  const outcome = (
    await gql<{ return: { withShipping: Outcome; itemsOnly: Outcome } }>(shop, token, SUGGESTED_REFUND, { id: returnId, lines: lines.map((l) => ({ returnLineItemId: l.id, quantity: l.quantity })) })
  ).return;
  return { status: ret.status, lines, ...outcome };
}

type Answer = "approve" | "decline" | "quote" | "refund";

/**
 * POST /api/shopify/return { businessId, returnId, answer, note?, number?, shipping? }, about a return the customer asked for in Shopify:
 * approve or decline it (Shopify emails the customer either way, a decline with the note, if any); quote what refunding it
 * gives back; or refund it (with the shipping, or not), which also closes it in Shopify. Stock stays Stavoz's business:
 * nothing is restocked in Shopify, the shop puts items back in Stavoz and Stavoz sends the counts.
 */
async function answerReturn(env: Env, request: Request) {
  const { businessId, returnId, answer, note = "", number, shipping = false, deduct = 0, label } = (await request.json()) as {
    businessId: string;
    returnId: string;
    answer: Answer;
    note?: string;
    number?: string;
    shipping?: boolean;
    deduct?: number;
    label?: { url: string; tracking?: string; trackingUrl?: string };
  };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  if (!/^gid:\/\/shopify\/Return\/\d+$/.test(String(returnId)) || !["approve", "decline", "quote", "refund"].includes(answer)) return json({ error: "Not a Shopify return" }, 400);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  const what =
    answer === "approve" ? "Return approved" : answer === "decline" ? `Return declined${note.trim() ? ` · ${note.trim().slice(0, 100)}` : ""}` : answer === "refund" ? `Return refunded${shipping ? " with shipping" : ""}` : "";
  const log = (ok: boolean, text: string) => (what ? logShopify(env, businessId, { direction: "out", kind: `return ${answer}`, order: number, what, ok, answer: text }) : Promise.resolve());
  const refused = async (errors: { message: string }[]) => {
    const message = /access|scope|permission/i.test(errors[0].message) ? RETURNS_RECONNECT : `Shopify said: ${errors[0].message}`;
    await log(false, message);
    return json({ error: message }, 409);
  };
  try {
    const token = await freshToken(env, conn);
    if (answer === "quote") {
      const s = await suggestRefund(conn.shop, token, returnId);
      return json({ ok: true, ...refundQuote(s.withShipping, s.itemsOnly) });
    }
    if (answer === "refund") {
      const s = await suggestRefund(conn.shop, token, returnId);
      if (s.status === "CLOSED") return json({ ok: true, amount: 0, already: true }); // processed in Shopify already
      const outcome = shipping ? s.withShipping : s.itemsOnly;
      const off = Math.min(Math.max(0, Number(deduct) || 0), amountOf(outcome));
      const transactions = refundTransactions(outcome, off);
      const done = (
        await gql<{ returnProcess: { return: { status: string } | null; userErrors: { message: string }[] } }>(conn.shop, token, PROCESS_RETURN, {
          input: {
            returnId,
            returnLineItems: s.lines,
            refundShipping: { fullRefund: shipping },
            notifyCustomer: true,
            ...(transactions.length && { financialTransfer: { issueRefund: { orderTransactions: transactions } } }),
          },
        })
      ).returnProcess;
      if (done.userErrors.length) return await refused(done.userErrors);
      // Processing every item closes the return; if Shopify left it open, close it
      if (done.return?.status !== "CLOSED") {
        const closed = (await gql<{ returnClose: { userErrors: { message: string }[] } }>(conn.shop, token, CLOSE_RETURN, { id: returnId })).returnClose;
        if (closed.userErrors.length) console.error("shopify returnClose", closed.userErrors);
      }
      const amount = Math.round((amountOf(outcome) - off) * 100) / 100;
      const currency = outcome.financialTransfer?.amount?.presentmentMoney.currencyCode ?? "";
      await log(true, `Refunded ${amount.toFixed(2)} ${currency} in Shopify, return closed, customer emailed`.replace("  ", " "));
      return json({ ok: true, amount, currency });
    }
    const errors =
      answer === "approve"
        ? (await gql<{ returnApproveRequest: { userErrors: { message: string }[] } }>(conn.shop, token, APPROVE_RETURN, { input: { id: returnId, notifyCustomer: true } })).returnApproveRequest.userErrors
        : (
            await gql<{ returnDeclineRequest: { userErrors: { message: string }[] } }>(conn.shop, token, DECLINE_RETURN, {
              input: { id: returnId, declineReason: "OTHER", notifyCustomer: true, ...(note.trim() && { declineNote: note.trim().slice(0, 500) }) },
            })
          ).returnDeclineRequest.userErrors;
    if (errors.length) return await refused(errors);
    // A return label bought in Stavoz goes on the return, and Shopify emails it to the customer
    if (answer === "approve" && label && /^https:\/\//.test(String(label.url))) {
      let problem = "";
      try {
        problem = await sendReturnLabel(conn.shop, token, returnId, label);
      } catch (e) {
        problem = String((e as Error).message ?? e).slice(0, 200);
      }
      await log(!problem, problem ? `Approved in Shopify, but the label didn't go on the return: ${problem}` : "Approved in Shopify, return label emailed to the customer");
      return json({ ok: true, labelSent: !problem, ...(problem && { labelProblem: problem }) });
    }
    await log(true, answer === "approve" ? "Approved in Shopify, customer emailed" : "Declined in Shopify, customer emailed");
    return json({ ok: true });
  } catch (e) {
    if (/access denied|access scope|not approved|ACCESS_DENIED|GraphQL 403/i.test(String(e))) {
      await log(false, RETURNS_RECONNECT);
      return json({ error: RETURNS_RECONNECT }, 409);
    }
    const text = String((e as Error).message ?? e).slice(0, 200);
    await log(false, `Couldn't reach Shopify: ${text}`);
    if (answer === "quote" || answer === "refund") return json({ error: `Shopify didn't answer: ${text.replace(/^Shopify GraphQL:? ?/, "")}` }, 502);
    throw e;
  }
}

/** POST /api/shopify/disconnect { businessId }: Stavoz stops reading orders and sending stock */
async function disconnect(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can disconnect Shopify" }, 403);
  await db(env, `shopify_connections?business_id=eq.${businessId}`, { method: "DELETE" });
  return json({ ok: true });
}

/**
 * POST /api/shopify/link { businessId, code }: the store was installed from the Shopify App Store and got a
 * business of its own; the owner already used Stavoz, so they move the store to their business with the
 * code Stavoz showed inside Shopify. The store's own business goes if nobody else uses it.
 */
async function link(env: Env, request: Request) {
  const { businessId, code } = (await request.json()) as { businessId: string; code: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can link a store" }, 403);
  const clean = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 8) return json({ error: "Type the 8-character code Stavoz shows in your Shopify admin." }, 400);
  const conn = await connectionWhere(env, `link_code=eq.${clean}&link_code_expires=gt.${new Date().toISOString()}`);
  if (!conn) return json({ error: "That code didn't work. Codes last 15 minutes: get a new one in Shopify (Settings → Shopify)." }, 404);
  if (conn.business_id === businessId) return json({ ok: true, shop: conn.shop_name || conn.shop });
  if (await connectionWhere(env, `business_id=eq.${businessId}`)) return json({ error: "This business is already connected to a Shopify store. Disconnect it first." }, 409);
  const old = conn.business_id;
  const moved = await db(env, `shopify_connections?business_id=eq.${old}`, { method: "PATCH", body: JSON.stringify({ business_id: businessId, link_code: null, link_code_expires: null, pushed: { webhooks: WEBHOOKS_VERSION }, matched: 0 }) });
  if (!moved.ok) throw new Error(`database ${moved.status}`);
  await db(env, `businesses?id=eq.${old}`, { method: "PATCH", body: JSON.stringify({ shopify_shop: null }) });
  await db(env, `businesses?id=eq.${businessId}`, { method: "PATCH", body: JSON.stringify({ shopify_shop: conn.shop }) });
  // The store's own business was only made for it: remove it unless someone joined it
  const members = await db(env, `members?business_id=eq.${old}&select=user_id&limit=1`);
  if (members.ok && !((await members.json()) as unknown[]).length) await db(env, `businesses?id=eq.${old}&created_by=is.null`, { method: "DELETE" });
  return json({ ok: true, shop: conn.shop_name || conn.shop });
}

/** POST /api/shopify/push { businessId }: send stock to Shopify now (any team member) */
async function push(env: Env, request: Request) {
  if (!shopifyConfigured(env)) return json({ error: "Shopify isn't set up on this server yet" }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
  if (!conn) return json({ error: "Shopify isn't connected" }, 404);
  return json({ ok: true, ...(await pushStock(env, conn)) });
}

// ── Webhooks from Shopify ─────────────────────────────────────────────────────────────────────

async function webhook(env: Env, request: Request, ctx?: { waitUntil(p: Promise<unknown>): void }) {
  if (!shopifyConfigured(env)) return json({ ok: false }, 503);
  const raw = await request.text();
  if (!(await verifyWebhook(raw, request.headers.get("x-shopify-hmac-sha256"), env.SHOPIFY_CLIENT_SECRET!))) return json({ error: "Bad signature" }, 401);
  const topic = request.headers.get("x-shopify-topic") ?? "";
  const shop = request.headers.get("x-shopify-shop-domain") ?? "";
  // 48 hours after uninstalling: erase the store's data (the connection itself went at uninstall)
  if (topic === "shop/redact" && SHOP.test(shop)) {
    await redactShop(env, shop);
    return json({ ok: true });
  }
  const conn = SHOP.test(shop) ? await connectionWhere(env, `shop=eq.${shop}`) : null;
  if (!conn) return json({ ok: true }); // not linked to a business (any more)
  const body = JSON.parse(raw) as Record<string, unknown>;
  const pushLater = () => ctx?.waitUntil(pushStock(env, conn).catch((e) => console.error("shopify push", e)));

  if (topic === "app/uninstalled") {
    await db(env, `shopify_connections?business_id=eq.${conn.business_id}`, { method: "DELETE" });
    // Shopify ends the store's charges when Stavoz is uninstalled; installing again asks again (rule 1.2.2)
    await db(env, `subscriptions?business_id=eq.${conn.business_id}&source=eq.shopify`, { method: "PATCH", body: JSON.stringify({ status: "cancelled", external_id: null }) });
    return json({ ok: true });
  }
  if (topic === "customers/data_request") return json({ ok: true }); // Stavoz keeps only the name, address, phone and email on each order
  if (topic === "customers/redact") {
    for (const id of (body.orders_to_redact as (string | number)[] | undefined) ?? []) {
      const sale = await recordById<Record<string, unknown>>(env, conn.business_id, "sales", `shopify-${id}`);
      if (sale) await saveRecord(env, conn.business_id, "sales", `shopify-${id}`, { ...sale, customer: "Removed at the customer's request", address: undefined, shipTo: undefined, phone: undefined, email: undefined });
    }
    return json({ ok: true });
  }

  if (topic === "app_subscriptions/update") {
    await syncShopifyPlan(env, conn);
    return json({ ok: true });
  }
  const order = body as unknown as ShopifyOrder;
  const heard = IN_WORDS[topic];
  const note = (ok: boolean, answer?: string) =>
    heard &&
    logShopify(env, conn.business_id, {
      direction: "in",
      kind: topic,
      order: topic === "fulfillment_events/create" ? undefined : order.name,
      what: topic === "fulfillment_events/create" ? `${heard} · ${DELIVERY_WORDS[String(body.status)] ?? String(body.status)}` : heard,
      ok,
      ...(answer && { answer }),
    });

  // New orders and their shipping updates are part of syncing with Shopify: Pro
  if (!(await isPro(env, conn.business_id))) return (await note(false, "Not taken in: syncing orders is part of Pro"), json({ ok: true, paused: true }));
  await note(true);

  const id = `shopify-${order.id}`;
  const products = await recordsOf<StockProduct>(env, conn.business_id, "products");

  if (topic === "orders/create") {
    const { sale, unmatched } = salesOrderFrom(order, products, conn.time_zone);
    const ins = await db(env, "records", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ business_id: conn.business_id, collection: "sales", id, data: sale }]) });
    if (ins.status === 409) return json({ ok: true, duplicate: true });
    if (!ins.ok) throw new Error(`database ${ins.status}`);
    const seen = new Set(unmatched.map((u) => u.name));
    await patchConnection(env, conn.business_id, {
      last_order_at: new Date().toISOString(),
      unmatched: [...unmatched.map((u) => ({ ...u, at: sale.at })), ...(conn.unmatched ?? []).filter((u) => !seen.has(u.name))].slice(0, KEEP_UNMATCHED),
    });
    pushLater();
    return json({ ok: true, lines: sale.lines.length, unmatched: unmatched.length });
  }

  if (topic === "fulfillment_events/create") return json(await deliveryUpdate(env, conn, body as unknown as FulfillmentEvent));
  if (topic.startsWith("returns/")) return json(await returnUpdate(env, conn, body, topic));

  if (topic === "refunds/create") {
    const refund = body as unknown as ShopifyRefund;
    const rid = `shopify-${refund.order_id}`;
    const refunded = await recordById<RefundableSale>(env, conn.business_id, "sales", rid);
    if (!refunded) return json({ ok: true });
    const change = refundChanges(refunded, refund, products, localStamp(refund.created_at || new Date().toISOString(), conn.time_zone));
    if (!change) return json({ ok: true, duplicate: true });
    if (change.movements.length) {
      const ins = await db(env, "records", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(change.movements.map((m) => ({ business_id: conn.business_id, collection: "movements", id: m.id, data: m }))),
      });
      if (!ins.ok && ins.status !== 409) throw new Error(`database ${ins.status}`);
    }
    await saveRecord(env, conn.business_id, "sales", rid, change.sale);
    await logShopify(env, conn.business_id, { direction: "in", kind: topic, order: refunded.number, what: change.sale.events!.at(-1)!.what, ok: true });
    pushLater();
    return json({ ok: true, restocked: change.restocked, refunded: change.amount });
  }

  const sale = await recordById<{ status: string; number: string; customer: string; externalId?: string; lines: SaleLine[]; events?: SaleEvent[]; deliveredAt?: string; delivery?: string; payment?: { method?: string; paid: boolean } }>(env, conn.business_id, "sales", id);
  if (!sale) return json({ ok: true });

  // Paid later (cash on delivery taken in Shopify, or a payment that cleared): the order says Paid
  if (topic === "orders/paid") {
    if (sale.payment?.paid) return json({ ok: true });
    const at = localStamp(new Date().toISOString(), conn.time_zone);
    const method = paymentMethod(order.payment_gateway_names) ?? sale.payment?.method;
    await saveRecord(env, conn.business_id, "sales", id, { ...sale, payment: { ...(method && { method }), paid: true }, events: [...(sale.events ?? []), { at, what: "Paid", who: "Shopify" }] });
    return json({ ok: true, paid: true });
  }
  const pickup = isPickup(order);

  // Handed over in the shop after it was already marked shipped in Stavoz: just record the pickup (its stock is already out)
  if (topic === "orders/fulfilled" && pickup && sale.status === "shipped" && !sale.deliveredAt) {
    const at = localStamp(new Date().toISOString(), conn.time_zone);
    await saveRecord(env, conn.business_id, "sales", id, { ...sale, deliveredAt: at, delivery: "Picked up", events: [...(sale.events ?? []), { at, what: "Picked up", who: "Shopify" }] });
    pushLater();
    return json({ ok: true, pickedUp: true });
  }
  if (sale.status !== "toPack" && sale.status !== "packed") return json({ ok: true }); // already shipped or cancelled

  if (topic === "orders/cancelled") {
    await saveRecord(env, conn.business_id, "sales", id, { ...sale, status: "cancelled" });
    pushLater();
    return json({ ok: true, cancelled: true });
  }

  if (topic === "orders/fulfilled") {
    const at = localStamp(new Date().toISOString(), conn.time_zone);
    const movements = shippedMovements({ ...sale, externalId: String(order.id) }, products, at);
    if (movements.length) {
      const ins = await db(env, "records", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(movements.map((m) => ({ business_id: conn.business_id, collection: "movements", id: m.id, data: m }))),
      });
      if (!ins.ok && ins.status !== 409) throw new Error(`database ${ins.status}`);
    }
    const f = order.fulfillments?.find((x) => x.tracking_number) ?? order.fulfillments?.[0];
    const carrier = f?.tracking_company || undefined;
    const tracking = f?.tracking_number || undefined;
    const trackingUrl = f?.tracking_url || undefined;
    await saveRecord(env, conn.business_id, "sales", id, {
      ...sale,
      status: "shipped",
      shippedAt: at,
      ...(pickup && { deliveredAt: at, delivery: "Picked up" }),
      ...(carrier && { carrier }),
      ...(tracking && { tracking }),
      ...(trackingUrl && { trackingUrl }),
      events: [...(sale.events ?? []), { at, what: pickup ? "Picked up" : `Shipped${carrier ? ` with ${carrier}` : ""}${tracking ? ` · ${tracking}` : ""}`, who: "Shopify" }],
    });
    pushLater();
    return json({ ok: true, shipped: true, recorded: movements.length, ...(pickup && { pickedUp: true }) });
  }
  return json({ ok: true });
}

/** Everything under /api/shopify */
export async function handleShopify(request: Request, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/shopify/webhook" && request.method === "POST") return await webhook(env, request, ctx);
    if (path === "/api/shopify/callback" && request.method === "GET") return await callback(env, request, ctx);
    if (path === "/api/shopify/status" && request.method === "POST") return await status(env, request);
    if (path === "/api/shopify/connect" && request.method === "POST") return await connect(env, request);
    if (path === "/api/shopify/disconnect" && request.method === "POST") return await disconnect(env, request);
    if (path === "/api/shopify/push" && request.method === "POST") return await push(env, request);
    if (path === "/api/shopify/link" && request.method === "POST") return await link(env, request);
    if (path === "/api/shopify/installed" && request.method === "POST") return await installed(env, request, ctx);
    if (path === "/api/shopify/products" && request.method === "POST") return await listProducts(env, request);
    if (path === "/api/shopify/image" && request.method === "GET") return await image(request);
    if (path === "/api/shopify/locations" && request.method === "POST") return await locations(env, request);
    if (path === "/api/shopify/location" && request.method === "POST") return await setLocation(env, request);
    if (path === "/api/shopify/fulfil" && request.method === "POST") return await fulfil(env, request);
    if (path === "/api/shopify/log" && request.method === "POST") return await readLog(env, request);
    if (path === "/api/shopify/return" && request.method === "POST") return await answerReturn(env, request);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    ctx?.waitUntil(logServerError(env, path, e));
    return json({ error: "Something went wrong" }, 500);
  }
}
