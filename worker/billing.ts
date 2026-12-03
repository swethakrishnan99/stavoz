// Paying for Pro: US$19 a month or US$190 a year through Shopify for stores that use Stavoz inside the
// Shopify admin (Shopify's rule 1.2.1), and CA$19 / CA$190 through Stripe for everyone else. Both start
// with a 14-day free trial, once per business. Runs on the server only.
import { db, json, roleOf, same, verifyShopifyIdToken, businessOfShop, type Env } from "./shared";
import { connectionWhere, freshToken, gql, type Connection } from "./shopify";
import { FREE_LIMITS, isProSubscription, saveSubscription, subscriptionOf, type Subscription, type SubscriptionStatus, inBeta, BETA_ENDS, BETA_NOTICE } from "./plan";
import { logServerError } from "./errors";

export const PRICE = { month: 19, year: 190 };
export const TRIAL_DAYS = 14;
const STRIPE = "https://api.stripe.com/v1";
/** Pinned, so a change on Stripe's side never changes what the server reads */
export const STRIPE_VERSION = "2026-10-28.endive";

export const stripeConfigured = (env: Env) => !!(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_MONTHLY && env.STRIPE_PRICE_YEARLY && env.SUPABASE_SERVICE_KEY);
/** Stripe Tax works out and adds sales tax at checkout. Off until it's set up in Stripe (docs/billing.md),
 *  because Checkout refuses to open while Stripe Tax has no head office address. */
export const stripeTaxOn = (env: Env) => env.STRIPE_TAX === "on";
const canTrial = (s: Subscription | null) => !s?.trial_used;
const iso = (seconds?: number | null) => (seconds ? new Date(seconds * 1000).toISOString() : null);

// ── Stripe ────────────────────────────────────────────────────────────────────────────────────

/** Stripe's form encoding: nested keys in brackets */
function form(data: Record<string, unknown>, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.set(key, String(v));
  }
  return out;
}

async function stripe<T>(env: Env, method: "GET" | "POST" | "DELETE", path: string, data: Record<string, unknown> = {}, idempotencyKey?: string): Promise<T> {
  const res = await fetch(`${STRIPE}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": STRIPE_VERSION,
      // the same create twice (a double click, a retry) makes one thing in Stripe, not two
      ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
    },
    ...(method === "POST" && { body: form(data) }),
  });
  const body = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe: ${body.error?.message ?? res.status}`);
  return body;
}

export interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  trial_end?: number | null;
  metadata?: { business_id?: string };
  items?: { data: { current_period_end?: number; price?: { id?: string; recurring?: { interval?: string } } }[] };
}

/** Stripe's words for a subscription, as Stavoz keeps them */
export function fromStripe(sub: StripeSubscription): Omit<Subscription, "business_id" | "stripe_customer" | "trial_used"> & { trial_used?: boolean } {
  const status: SubscriptionStatus =
    sub.status === "trialing" ? "trialing" : sub.status === "active" ? "active" : sub.status === "past_due" || sub.status === "unpaid" ? "past_due" : "cancelled";
  const item = sub.items?.data?.[0];
  const interval = item?.price?.recurring?.interval;
  return {
    source: "stripe",
    status,
    interval: interval === "year" ? "year" : interval === "month" ? "month" : null,
    // newer Stripe versions keep the period on the item
    current_period_end: iso(sub.current_period_end ?? item?.current_period_end),
    trial_ends_at: iso(sub.trial_end),
    cancel_at_period_end: !!sub.cancel_at_period_end,
    external_id: sub.id,
    ...(sub.trial_end && { trial_used: true }),
  };
}

async function hexHmac(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stripe signs each webhook: "t=<time>,v1=<signature>"; refused if changed or older than 5 minutes */
export async function verifyStripeSignature(raw: string, header: string | null, secret: string, now = Date.now()) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2)) as [string, string][]);
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const expected = await hexHmac(secret, `${t}.${raw}`);
  return header
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .some((p) => same(p.slice(3), expected));
}

/** Which business a Stripe customer pays for: Stavoz's own record first, the customer's label second */
async function businessOfCustomer(env: Env, customer: string, fallback?: string) {
  const res = await db(env, `subscriptions?stripe_customer=eq.${encodeURIComponent(customer)}&select=business_id`);
  const row = res.ok ? ((await res.json()) as { business_id: string }[])[0] : undefined;
  const id = row?.business_id ?? fallback;
  return id && /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

async function saveFromStripe(env: Env, sub: StripeSubscription) {
  const businessId = await businessOfCustomer(env, sub.customer, sub.metadata?.business_id);
  if (!businessId) return;
  const before = await subscriptionOf(env, businessId);
  // A Shopify (or hand-set) plan isn't replaced by an old Stripe one ending
  if (before && before.source !== "stripe" && isProSubscription(before) && before.external_id !== sub.id) return;
  const s = fromStripe(sub);
  await saveSubscription(env, { business_id: businessId, ...s, stripe_customer: sub.customer, trial_used: !!(before?.trial_used || s.trial_used) });
}

/** Events can come twice or out of order, so the subscription is read fresh from Stripe each time */
const refresh = async (env: Env, id: string) => saveFromStripe(env, await stripe<StripeSubscription>(env, "GET", `subscriptions/${encodeURIComponent(id)}`));

/** An invoice's subscription: newer Stripe versions keep it under parent */
export function subscriptionOfInvoice(inv: Record<string, unknown>): string | null {
  const parent = inv.parent as { subscription_details?: { subscription?: string | { id: string } } } | undefined;
  const sub = parent?.subscription_details?.subscription ?? (inv.subscription as string | { id: string } | undefined);
  return typeof sub === "string" ? sub : (sub?.id ?? null);
}

const money = (amount: unknown, currency: unknown) => `${String(currency ?? "").toUpperCase()} ${(Number(amount ?? 0) / 100).toFixed(2)}`;

/** Things to act on by hand: they arrive in the alert email (docs/alerts.md) */
export function stripeNotice(type: string, o: Record<string, unknown>): string | null {
  if (type === "charge.dispute.created") {
    const due = (o.evidence_details as { due_by?: number } | undefined)?.due_by;
    return `A customer disputed a payment (${o.id}, ${money(o.amount, o.currency)}, reason: ${o.reason ?? "not given"}). Answer it in Stripe → Disputes${due ? ` by ${iso(due)!.slice(0, 10)}` : ""}.`;
  }
  if (type === "radar.early_fraud_warning.created") return `Stripe warns that a payment may be fraud (${o.charge}). Check it in Stripe; refunding it now avoids a dispute.`;
  if (type === "charge.refunded") return `A payment was refunded (${o.id}, ${money(o.amount_refunded, o.currency)}).`;
  return null;
}

async function stripeWebhook(env: Env, request: Request) {
  if (!env.STRIPE_WEBHOOK_SECRET || !stripeConfigured(env)) return json({ ok: false }, 503);
  const raw = await request.text();
  if (!(await verifyStripeSignature(raw, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET))) return json({ error: "Bad signature" }, 400);
  const event = JSON.parse(raw) as { type: string; data: { object: Record<string, unknown> } };
  const o = event.data.object;
  if (/^customer\.subscription\.(created|updated|deleted|paused|resumed)$/.test(event.type)) await refresh(env, o.id as string);
  if (event.type === "checkout.session.completed" && typeof o.subscription === "string") await refresh(env, o.subscription);
  // paid or not: the subscription's status says which (past_due while Stripe retries the card)
  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const id = subscriptionOfInvoice(o);
    if (id) await refresh(env, id);
  }
  const notice = stripeNotice(event.type, o);
  if (notice) await logServerError(env, "stripe", new Error(notice));
  return json({ received: true });
}

/** POST /api/billing/checkout { businessId, interval } → Stripe's payment page */
async function checkout(env: Env, request: Request) {
  if (inBeta()) return json({ error: BETA_NOTICE }, 409);
  if (!stripeConfigured(env)) return json({ error: "Paying by card isn't set up on this server yet." }, 503);
  const { businessId, interval } = (await request.json()) as { businessId: string; interval: "month" | "year" };
  if ((await roleOf(env, request, businessId)) !== "Owner") return json({ error: "Only the owner can change the plan." }, 403);
  const before = await subscriptionOf(env, businessId);
  if (isProSubscription(before)) return json({ error: "This business is already on Pro." }, 409);
  let customer = before?.stripe_customer;
  if (!customer) {
    customer = (await stripe<{ id: string }>(env, "POST", "customers", { metadata: { business_id: businessId } }, `customer-${businessId}`)).id;
    await saveSubscription(env, { business_id: businessId, source: "stripe", status: before?.status ?? "cancelled", stripe_customer: customer });
  }
  const origin = new URL(request.url).origin;
  const session = await stripe<{ url: string }>(env, "POST", "checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: businessId,
    line_items: { 0: { price: interval === "year" ? env.STRIPE_PRICE_YEARLY : env.STRIPE_PRICE_MONTHLY, quantity: 1 } },
    subscription_data: { metadata: { business_id: businessId }, ...(canTrial(before) && { trial_period_days: TRIAL_DAYS }) },
    allow_promotion_codes: "true",
    ...(stripeTaxOn(env) && {
      automatic_tax: { enabled: "true" },
      // Canada needs a full address to know the tax; it's saved on the customer for renewals
      billing_address_collection: "required",
      customer_update: { address: "auto", name: "auto" },
      // a business with a GST/HST or VAT number can add it, and it's on their invoices
      tax_id_collection: { enabled: "true" },
    }),
    success_url: `${origin}/settings/account?billing=success`,
    cancel_url: `${origin}/settings/account?billing=cancelled`,
  });
  return json({ url: session.url });
}

/** POST /api/billing/portal { businessId } → Stripe's page to switch between monthly and yearly, update the card or cancel */
async function portal(env: Env, request: Request) {
  if (!stripeConfigured(env)) return json({ error: "Paying by card isn't set up on this server yet." }, 503);
  const { businessId } = (await request.json()) as { businessId: string };
  if ((await roleOf(env, request, businessId)) !== "Owner") return json({ error: "Only the owner can change the plan." }, 403);
  const s = await subscriptionOf(env, businessId);
  if (!s?.stripe_customer) return json({ error: "There's no card payment for this business." }, 404);
  const session = await stripe<{ url: string }>(env, "POST", "billing_portal/sessions", { customer: s.stripe_customer, return_url: `${new URL(request.url).origin}/settings/account` });
  return json({ url: session.url });
}

// ── Shopify ───────────────────────────────────────────────────────────────────────────────────

interface ShopifySubscription {
  id: string;
  name: string;
  status: string; // ACTIVE, PENDING, DECLINED, EXPIRED, FROZEN, CANCELLED
  createdAt: string;
  currentPeriodEnd: string | null;
  trialDays: number;
  lineItems: { plan: { pricingDetails: { interval?: string } } }[];
}

const SUBSCRIPTIONS = `{ currentAppInstallation { activeSubscriptions { id name status createdAt currentPeriodEnd trialDays
  lineItems { plan { pricingDetails { ... on AppRecurringPricing { interval } } } } } } }`;

export function fromShopify(sub: ShopifySubscription | undefined, now = Date.now()): Pick<Subscription, "source" | "status" | "interval" | "current_period_end" | "trial_ends_at" | "cancel_at_period_end" | "external_id"> {
  if (!sub) return { source: "shopify", status: "cancelled", interval: null, current_period_end: null, trial_ends_at: null, cancel_at_period_end: false, external_id: null };
  const trialEnds = sub.trialDays ? new Date(Date.parse(sub.createdAt) + sub.trialDays * 86_400_000).toISOString() : null;
  const status: SubscriptionStatus = sub.status === "ACTIVE" ? (trialEnds && Date.parse(trialEnds) > now ? "trialing" : "active") : sub.status === "FROZEN" ? "past_due" : "cancelled";
  return {
    source: "shopify",
    status,
    interval: sub.lineItems[0]?.plan.pricingDetails.interval === "ANNUAL" ? "year" : "month",
    current_period_end: sub.currentPeriodEnd,
    trial_ends_at: trialEnds,
    cancel_at_period_end: false,
    external_id: sub.id,
  };
}

/** Asks Shopify what the store pays for now, and keeps that */
export async function syncShopifyPlan(env: Env, conn: Connection) {
  const token = await freshToken(env, conn);
  const data = await gql<{ currentAppInstallation: { activeSubscriptions: ShopifySubscription[] } }>(conn.shop, token, SUBSCRIPTIONS);
  const sub = data.currentAppInstallation.activeSubscriptions.find((s) => s.status === "ACTIVE" || s.status === "FROZEN");
  const before = await subscriptionOf(env, conn.business_id);
  // Paying by card or set by hand: Shopify having nothing doesn't end that
  if (!sub && before && before.source !== "shopify") return before;
  const s = fromShopify(sub);
  await saveSubscription(env, { business_id: conn.business_id, ...s, trial_used: !!(before?.trial_used || (sub && sub.trialDays > 0)) });
  return { ...before, ...s };
}

/** The store, from the Shopify admin's ID token, and its connection */
async function embeddedStore(env: Env, request: Request) {
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  const s = await verifyShopifyIdToken(token, env);
  if (!s) return null;
  const businessId = await businessOfShop(env, s.shop);
  const conn = businessId ? await connectionWhere(env, `business_id=eq.${businessId}`) : null;
  return conn;
}

/** POST /api/billing/shopify/subscribe { interval } (inside the Shopify admin) → Shopify's page to approve the charge */
async function shopifySubscribe(env: Env, request: Request) {
  if (inBeta()) return json({ error: BETA_NOTICE }, 409);
  const conn = await embeddedStore(env, request);
  if (!conn) return json({ error: "Open Stavoz from your Shopify admin to choose a plan." }, 403);
  const { interval } = (await request.json()) as { interval: "month" | "year" };
  const before = await subscriptionOf(env, conn.business_id);
  const token = await freshToken(env, conn);
  const dev = await gql<{ shop: { plan: { partnerDevelopment: boolean } } }>(conn.shop, token, "{ shop { plan { partnerDevelopment } } }").catch(() => null);
  const data = await gql<{ appSubscriptionCreate: { confirmationUrl: string | null; userErrors: { message: string }[] } }>(
    conn.shop,
    token,
    `mutation($name: String!, $returnUrl: URL!, $trialDays: Int, $test: Boolean, $lineItems: [AppSubscriptionLineItemInput!]!) {
      appSubscriptionCreate(name: $name, returnUrl: $returnUrl, trialDays: $trialDays, test: $test, lineItems: $lineItems, replacementBehavior: APPLY_IMMEDIATELY) {
        confirmationUrl userErrors { message } } }`,
    {
      name: interval === "year" ? "Stavoz Pro (yearly)" : "Stavoz Pro (monthly)",
      returnUrl: `${new URL(request.url).origin}/api/billing/shopify/return?shop=${conn.shop}`,
      trialDays: canTrial(before) ? TRIAL_DAYS : 0,
      // Development stores can't be charged: Shopify shows a test charge instead
      test: !!dev?.shop.plan.partnerDevelopment,
      lineItems: [{ plan: { appRecurringPricingDetails: { price: { amount: interval === "year" ? PRICE.year : PRICE.month, currencyCode: "USD" }, interval: interval === "year" ? "ANNUAL" : "EVERY_30_DAYS" } } }],
    },
  );
  const r = data.appSubscriptionCreate;
  if (r.userErrors.length || !r.confirmationUrl) return json({ error: `Shopify: ${r.userErrors.map((e) => e.message).join("; ") || "no approval page"}` }, 400);
  return json({ url: r.confirmationUrl });
}

/** GET /api/billing/shopify/return?shop=…: back from approving (or declining) in Shopify; Shopify's answer is the truth */
async function shopifyReturn(env: Env, request: Request, clientId: string) {
  const shop = new URL(request.url).searchParams.get("shop") ?? "";
  const conn = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop) ? await connectionWhere(env, `shop=eq.${shop}`) : null;
  if (conn) await syncShopifyPlan(env, conn).catch((e) => console.error("shopify plan", e));
  // Back into Stavoz inside the admin, on the plan page
  return Response.redirect(conn ? `https://${conn.shop}/admin/apps/${clientId}/settings/account?billing=done` : "https://stavoz.app/", 302);
}

/** POST /api/billing/shopify/cancel (inside the Shopify admin): back to Free */
async function shopifyCancel(env: Env, request: Request) {
  const conn = await embeddedStore(env, request);
  if (!conn) return json({ error: "Open Stavoz from your Shopify admin to change the plan." }, 403);
  const s = await subscriptionOf(env, conn.business_id);
  if (s?.source !== "shopify" || !s.external_id) return json({ error: "This store isn't paying through Shopify." }, 404);
  const token = await freshToken(env, conn);
  const data = await gql<{ appSubscriptionCancel: { userErrors: { message: string }[] } }>(conn.shop, token, `mutation($id: ID!) { appSubscriptionCancel(id: $id) { userErrors { message } } }`, { id: s.external_id });
  if (data.appSubscriptionCancel.userErrors.length) return json({ error: `Shopify: ${data.appSubscriptionCancel.userErrors.map((e) => e.message).join("; ")}` }, 400);
  await saveSubscription(env, { business_id: conn.business_id, status: "cancelled", external_id: null });
  return json({ ok: true });
}

// ── Status, for the app ───────────────────────────────────────────────────────────────────────

/** POST /api/billing/status { businessId }: the plan, and how this person can change it */
async function status(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  const role = await roleOf(env, request, businessId);
  if (!role) return json({ error: "Not allowed" }, 403);
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
  const inShopify = !!(await verifyShopifyIdToken(token, env));
  const s = await subscriptionOf(env, businessId);
  return json({
    pro: inBeta() || isProSubscription(s),
    beta: inBeta() ? BETA_ENDS : null, // free for everyone until then, and nothing can be bought
    ...(s && { source: s.source, status: s.status, interval: s.interval, periodEnd: s.current_period_end, trialEndsAt: s.trial_ends_at, cancelAtPeriodEnd: s.cancel_at_period_end }),
    canTrial: canTrial(s),
    // Inside Shopify, Shopify bills; outside, Stripe does (unless the store already pays through Shopify)
    payWith: inShopify ? "shopify" : stripeConfigured(env) ? "stripe" : null,
    owner: role === "Owner",
    prices: inShopify ? { currency: "USD", ...PRICE } : { currency: "CAD", ...PRICE, plusTax: stripeTaxOn(env) },
    limits: FREE_LIMITS,
  });
}

export async function handleBilling(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path === "/api/billing/webhook" && request.method === "POST") return stripeWebhook(env, request);
  if (path === "/api/billing/shopify/return" && request.method === "GET") return shopifyReturn(env, request, env.SHOPIFY_CLIENT_ID ?? "");
  if (request.method !== "POST") return json({ error: "Not found" }, 404);
  if (!env.SUPABASE_SERVICE_KEY) return json({ error: "Billing isn't set up on this server yet." }, 503);
  if (path === "/api/billing/status") return status(env, request);
  if (path === "/api/billing/checkout") return checkout(env, request);
  if (path === "/api/billing/portal") return portal(env, request);
  if (path === "/api/billing/shopify/subscribe") return shopifySubscribe(env, request);
  if (path === "/api/billing/shopify/cancel") return shopifyCancel(env, request);
  return json({ error: "Not found" }, 404);
}

/** A business is being deleted: stop its payments first (best effort; nothing more is charged either way once it's gone from Stavoz) */
export async function endPlan(env: Env, businessId: string) {
  const s = await subscriptionOf(env, businessId);
  if (!s?.external_id || !isProSubscription(s)) return;
  if (s.source === "stripe" && stripeConfigured(env)) {
    await stripe(env, "DELETE", `subscriptions/${encodeURIComponent(s.external_id)}`).catch((e) => console.error("stripe cancel", e));
  }
  if (s.source === "shopify") {
    const conn = await connectionWhere(env, `business_id=eq.${businessId}`);
    if (conn) await gql(conn.shop, await freshToken(env, conn), `mutation($id: ID!) { appSubscriptionCancel(id: $id) { userErrors { message } } }`, { id: s.external_id }).catch(() => undefined);
  }
}
