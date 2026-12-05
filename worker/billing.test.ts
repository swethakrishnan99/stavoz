// @vitest-environment node
import { fromShopify, fromStripe, handleBilling, stripeNotice, subscriptionOfInvoice, verifyStripeSignature, STRIPE_VERSION } from "./billing";
import type { Env } from "./shared";

// These tests are about paid plans, which start once the free beta is over
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-05-01T12:00:00Z") }));
afterEach(() => vi.useRealTimers());


const env = { SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SERVICE_KEY: "k", STRIPE_SECRET_KEY: "sk_test_1", STRIPE_WEBHOOK_SECRET: "whsec_1", STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_YEARLY: "price_y" } as Env;
const BIZ = "00000000-0000-4000-8000-0000000000b1";

async function stripeSign(raw: string, t = Math.floor(Date.now() / 1000), secret = "whsec_1") {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`));
  return `t=${t},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

describe("plans from Stripe and Shopify", () => {
  it("reads Stripe's subscription, wherever its period end is kept", () => {
    const base = { id: "sub_1", customer: "cus_1", metadata: { business_id: BIZ } };
    expect(fromStripe({ ...base, status: "trialing", trial_end: 1764000000, items: { data: [{ current_period_end: 1764000000, price: { recurring: { interval: "year" } } }] } })).toEqual({
      source: "stripe",
      status: "trialing",
      interval: "year",
      current_period_end: "2025-11-24T16:00:00.000Z",
      trial_ends_at: "2025-11-24T16:00:00.000Z",
      cancel_at_period_end: false,
      external_id: "sub_1",
      trial_used: true,
    });
    expect(fromStripe({ ...base, status: "active", current_period_end: 1764000000, cancel_at_period_end: true })).toMatchObject({ status: "active", current_period_end: "2025-11-24T16:00:00.000Z", cancel_at_period_end: true });
    expect(fromStripe({ ...base, status: "unpaid" }).status).toBe("past_due");
    expect(fromStripe({ ...base, status: "canceled" }).status).toBe("cancelled");
    expect(fromStripe({ ...base, status: "incomplete" }).status).toBe("cancelled");
  });

  it("reads Shopify's subscription, in its trial or after", () => {
    const sub = { id: "gid://shopify/AppSubscription/9", name: "Stavoz Pro (monthly)", status: "ACTIVE", createdAt: "2026-11-01T00:00:00Z", currentPeriodEnd: "2026-12-15T00:00:00Z", trialDays: 14, lineItems: [{ plan: { pricingDetails: { interval: "EVERY_30_DAYS" } } }] };
    expect(fromShopify(sub, Date.parse("2026-11-10T00:00:00Z"))).toEqual({ source: "shopify", status: "trialing", interval: "month", current_period_end: "2026-12-15T00:00:00Z", trial_ends_at: "2026-11-15T00:00:00.000Z", cancel_at_period_end: false, external_id: sub.id });
    expect(fromShopify(sub, Date.parse("2026-11-20T00:00:00Z")).status).toBe("active");
    expect(fromShopify({ ...sub, status: "FROZEN" }).status).toBe("past_due");
    expect(fromShopify(undefined).status).toBe("cancelled");
  });

  it("finds an invoice's subscription in old and new Stripe versions", () => {
    expect(subscriptionOfInvoice({ parent: { subscription_details: { subscription: "sub_new" } } })).toBe("sub_new");
    expect(subscriptionOfInvoice({ subscription: "sub_old" })).toBe("sub_old");
    expect(subscriptionOfInvoice({ subscription: { id: "sub_x" } })).toBe("sub_x");
    expect(subscriptionOfInvoice({})).toBeNull();
  });

  it("says what to do about disputes and fraud warnings", () => {
    expect(stripeNotice("charge.dispute.created", { id: "dp_1", amount: 1900, currency: "cad", reason: "fraudulent", evidence_details: { due_by: 1764000000 } })).toBe(
      "A customer disputed a payment (dp_1, CAD 19.00, reason: fraudulent). Answer it in Stripe → Disputes by 2025-11-24.",
    );
    expect(stripeNotice("radar.early_fraud_warning.created", { charge: "ch_1" })).toContain("ch_1");
    expect(stripeNotice("invoice.paid", {})).toBeNull();
  });

  it("only trusts webhooks Stripe signed in the last 5 minutes", async () => {
    const raw = '{"type":"customer.subscription.updated"}';
    expect(await verifyStripeSignature(raw, await stripeSign(raw), "whsec_1")).toBe(true);
    expect(await verifyStripeSignature(raw + " ", await stripeSign(raw), "whsec_1")).toBe(false);
    expect(await verifyStripeSignature(raw, await stripeSign(raw, Math.floor(Date.now() / 1000) - 600), "whsec_1")).toBe(false);
    expect(await verifyStripeSignature(raw, await stripeSign(raw, undefined, "other"), "whsec_1")).toBe(false);
    expect(await verifyStripeSignature(raw, null, "whsec_1")).toBe(false);
  });
});

describe("paying by card", () => {
  let calls: { url: string; method: string; body: string }[] = [];
  let saved: Record<string, unknown> | null = null;
  let current: Record<string, unknown>[] = [];
  const stub = (role = "Owner") =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET", body: String(init?.body ?? "") });
        const reply = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
        if (url.endsWith("/rpc/my_role")) return reply(role);
        if (url.includes("/subscriptions?business_id")) return reply(current);
        if (url.includes("/subscriptions?on_conflict")) return ((saved = { ...(saved ?? {}), ...JSON.parse(String(init!.body)) }), new Response(null, { status: 201 }));
        if (url === "https://api.stripe.com/v1/customers") return reply({ id: "cus_new" });
        if (url === "https://api.stripe.com/v1/checkout/sessions") return reply({ url: "https://checkout.stripe.com/c/pay/cs_1" });
        if (url.startsWith("https://api.stripe.com/v1/subscriptions/")) return reply({ id: "sub_1", customer: "cus_new", status: "trialing", trial_end: 1764000000, metadata: { business_id: BIZ }, items: { data: [{ current_period_end: 1764000000, price: { recurring: { interval: "month" } } }] } });
        return reply([]);
      }),
    );
  beforeEach(() => {
    calls = [];
    saved = null;
    current = [];
  });
  afterEach(() => vi.unstubAllGlobals());
  const post = (path: string, body: unknown, headers: Record<string, string> = { Authorization: "Bearer user-token" }) =>
    handleBilling(new Request(`https://stavoz.app/api/billing/${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), env);

  it("sends the owner to Stripe with a 14-day trial the first time", async () => {
    stub();
    const res = await post("checkout", { businessId: BIZ, interval: "month" });
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_1" });
    const session = new URLSearchParams(calls.find((c) => c.url.endsWith("/checkout/sessions"))!.body);
    expect(session.get("line_items[0][price]")).toBe("price_m");
    // no tax until Stripe Tax is set up
    expect(session.has("automatic_tax[enabled]")).toBe(false);
    expect(session.get("subscription_data[trial_period_days]")).toBe("14");
    expect(session.get("subscription_data[metadata][business_id]")).toBe(BIZ);
    expect(session.get("success_url")).toBe("https://stavoz.app/settings/account?billing=success");
  });

  it("adds sales tax once Stripe Tax is on, and asks for the address it needs", async () => {
    stub();
    await handleBilling(new Request("https://stavoz.app/api/billing/checkout", { method: "POST", headers: { Authorization: "Bearer user-token" }, body: JSON.stringify({ businessId: BIZ, interval: "month" }) }), { ...env, STRIPE_TAX: "on" });
    const session = new URLSearchParams(calls.find((c) => c.url.endsWith("/checkout/sessions"))!.body);
    expect(session.get("automatic_tax[enabled]")).toBe("true");
    expect(session.get("billing_address_collection")).toBe("required");
    expect(session.get("customer_update[address]")).toBe("auto");
    expect(session.get("tax_id_collection[enabled]")).toBe("true");
  });

  it("asks Stripe with a pinned version, and makes one customer even when asked twice", async () => {
    const seen: Headers[] = [];
    stub();
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (url.startsWith("https://api.stripe.com") && seen.push(new Headers(init?.headers)), inner(url, init))));
    await post("checkout", { businessId: BIZ, interval: "month" });
    expect(seen.every((h) => h.get("Stripe-Version") === STRIPE_VERSION)).toBe(true);
    expect(seen[0].get("Idempotency-Key")).toBe(`customer-${BIZ}`);
  });

  it("no second trial, and only the owner chooses", async () => {
    stub();
    current = [{ business_id: BIZ, source: "stripe", status: "cancelled", stripe_customer: "cus_old", trial_used: true }];
    await post("checkout", { businessId: BIZ, interval: "year" });
    const session = new URLSearchParams(calls.find((c) => c.url.endsWith("/checkout/sessions"))!.body);
    expect(session.get("customer")).toBe("cus_old");
    expect(session.get("line_items[0][price]")).toBe("price_y");
    expect(session.has("subscription_data[trial_period_days]")).toBe(false);

    vi.unstubAllGlobals();
    stub("Manager");
    expect((await post("checkout", { businessId: BIZ, interval: "month" })).status).toBe(403);
  });

  it("keeps the plan Stripe says, when Stripe says it", async () => {
    stub();
    const raw = JSON.stringify({ type: "checkout.session.completed", data: { object: { subscription: "sub_1" } } });
    const res = await post("webhook", raw, { "Stripe-Signature": await stripeSign(raw) });
    expect(res.status).toBe(200);
    expect(saved).toMatchObject({ business_id: BIZ, source: "stripe", status: "trialing", interval: "month", stripe_customer: "cus_new", trial_used: true });
    expect((await post("webhook", raw, { "Stripe-Signature": "t=1,v1=nope" })).status).toBe(400);
  });

  it("reads the subscription fresh when a payment fails, and flags disputes", async () => {
    stub();
    const failed = JSON.stringify({ type: "invoice.payment_failed", data: { object: { parent: { subscription_details: { subscription: "sub_1" } } } } });
    expect((await post("webhook", failed, { "Stripe-Signature": await stripeSign(failed) })).status).toBe(200);
    expect(calls.some((c) => c.url === "https://api.stripe.com/v1/subscriptions/sub_1" && c.method === "GET")).toBe(true);
    expect(saved).toMatchObject({ business_id: BIZ, stripe_customer: "cus_new" });

    const dispute = JSON.stringify({ type: "charge.dispute.created", data: { object: { id: "dp_1", amount: 1900, currency: "cad" } } });
    await post("webhook", dispute, { "Stripe-Signature": await stripeSign(dispute) });
    expect(calls.some((c) => c.url.includes("app_errors") && c.body.includes("disputed"))).toBe(true);
  });

  it("tells the app the plan, the prices and how to pay", async () => {
    stub();
    current = [{ business_id: BIZ, source: "stripe", status: "active", interval: "year", current_period_end: "2027-11-18T00:00:00Z", trial_used: true, cancel_at_period_end: false }];
    expect(await (await post("status", { businessId: BIZ })).json()).toEqual({
      pro: true,
      source: "stripe",
      status: "active",
      interval: "year",
      periodEnd: "2027-11-18T00:00:00Z",
      cancelAtPeriodEnd: false,
      canTrial: false,
      payWith: "stripe",
      owner: true,
      prices: { currency: "CAD", month: 19, year: 190, plusTax: false },
      limits: { products: 500, team: 3 },
      beta: null,
    });
  });

  describe("the free beta", () => {
  beforeEach(() => vi.setSystemTime(new Date("2026-12-10T12:00:00Z")));

  it("gives everyone Pro, says when the beta ends, and can't charge anyone", async () => {
    stub();
    current = [];
    expect(await (await post("status", { businessId: BIZ })).json()).toMatchObject({ pro: true, beta: "2027-04-01T00:00:00-04:00" });
    const paying = await post("checkout", { businessId: BIZ, interval: "month" });
    expect(paying.status).toBe(409);
    expect((await paying.json()).error).toMatch(/free during the beta, until April 1, 2027/);
  });

  it("ends at midnight in Toronto on April 1", async () => {
    stub();
    current = [];
    vi.setSystemTime(new Date("2027-04-01T03:59:00Z"));
    expect((await (await post("status", { businessId: BIZ })).json()).pro).toBe(true);
    vi.setSystemTime(new Date("2027-04-01T04:00:00Z"));
    expect((await (await post("status", { businessId: BIZ })).json()).pro).toBe(false);
  });
});
});
