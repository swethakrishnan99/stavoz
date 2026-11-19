// @vitest-environment node
import { availableNow, flattenProducts, handleShopify, withDeliveryUpdate, pushPlan, salesOrderFrom, shippedMovements, shopDomain, verifyCallback, verifyWebhook, type ShopifyOrder, type StockProduct } from "./shopify";
import { makeState, type Env } from "./shared";

const SECRET = "shh";
const enc = new TextEncoder();
async function mac(message: string, as: "hex" | "b64") {
  const k = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
  return as === "hex" ? [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("") : btoa(String.fromCharCode(...bytes));
}

const products: StockProduct[] = [
  { id: "BKD-0009", name: "Croissant", unit: "pcs", loc: "Front counter", unitCost: 1.2, qty: 30 },
  { id: "BKD-0006", name: "Cinnamon roll", unit: "pcs", loc: "Front counter", unitCost: 1.1, qty: 10, barcode: "0 62000 41237 5" },
  { id: "PKG-0106", name: "Gift box", unit: "boxes", loc: "Back room", unitCost: 0.8, qty: 4 },
  { id: "BKD-0020", name: "Pastry gift box", unit: "boxes", loc: "Front counter", unitCost: 0, qty: 0, bundle: [{ productId: "BKD-0009", qty: 3 }, { productId: "BKD-0006", qty: 3 }, { productId: "PKG-0106", qty: 1 }] },
];

const order: ShopifyOrder = {
  id: 5814793224359,
  name: "#1042",
  created_at: "2026-11-16T09:14:03-05:00",
  customer: { first_name: "Priya", last_name: "Raman" },
  shipping_address: { name: "Priya Raman", address1: "88 Queen St E", address2: "", city: "Toronto", province_code: "ON", zip: "M5C 1S6" },
  line_items: [
    { id: 1, title: "Pastry gift box", variant_title: null, sku: "BKD-0020", quantity: 1, price: "24.00" },
    { id: 2, title: "Croissant", variant_title: "Default Title", sku: "", quantity: 4, price: "3.75" },
    { id: 3, title: "Tote bag", variant_title: "Blue", sku: "TOTE-1", quantity: 1, price: "12.00" },
  ],
};

describe("Shopify helpers", () => {
  it("understands the ways people type their store's address", () => {
    expect(shopDomain("maple-bakery")).toBe("maple-bakery.myshopify.com");
    expect(shopDomain(" Maple-Bakery.myshopify.com ")).toBe("maple-bakery.myshopify.com");
    expect(shopDomain("https://maple-bakery.myshopify.com/admin/products")).toBe("maple-bakery.myshopify.com");
    expect(shopDomain("https://admin.shopify.com/store/maple-bakery/orders")).toBe("maple-bakery.myshopify.com");
    expect(shopDomain("maple bakery")).toBeNull();
    expect(shopDomain("evil.com/x.myshopify.com")).toBeNull();
  });

  it("checks Shopify's signatures on the return link and on webhooks", async () => {
    const params = new URLSearchParams({ code: "abc", shop: "maple-bakery.myshopify.com", state: "s", timestamp: "1" });
    params.set("hmac", await mac("code=abc&shop=maple-bakery.myshopify.com&state=s&timestamp=1", "hex"));
    expect(await verifyCallback(params, SECRET)).toBe(true);
    params.set("shop", "other.myshopify.com");
    expect(await verifyCallback(params, SECRET)).toBe(false);

    const body = JSON.stringify(order);
    expect(await verifyWebhook(body, await mac(body, "b64"), SECRET)).toBe(true);
    expect(await verifyWebhook(body + " ", await mac(body, "b64"), SECRET)).toBe(false);
    expect(await verifyWebhook(body, null, SECRET)).toBe(false);
  });

  it("turns an order into one to pack, matching by SKU or name", () => {
    const { sale, unmatched } = salesOrderFrom(order, products, "America/Toronto");
    expect(sale).toMatchObject({ id: "shopify-5814793224359", number: "#1042", channel: "Shopify", customer: "Priya Raman", address: "88 Queen St E, Toronto ON M5C 1S6", at: "2026-11-16T09:14", status: "toPack" });
    expect(sale.lines).toEqual([
      { productId: "BKD-0020", name: "Pastry gift box", qty: 1, price: 24 },
      { productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75 },
      { productId: "", name: "Tote bag, Blue", qty: 1, price: 12 },
    ]);
    expect(unmatched).toEqual([{ name: "Tote bag, Blue", sku: "TOTE-1" }]);
  });

  it("takes a shipped order's stock out once per product, bundles by their items", () => {
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    const moves = shippedMovements(sale, products, "2026-11-16T15:00");
    expect(moves.map((m) => [m.id, m.qty])).toEqual([
      ["shopify-5814793224359-BKD-0009", 7],
      ["shopify-5814793224359-BKD-0006", 3],
      ["shopify-5814793224359-PKG-0106", 1],
    ]);
    expect(moves[0]).toMatchObject({ kind: "out", reason: "Sold", who: "Shopify" });
  });

  it("turns Shopify's parcel updates into the order's history, and notices delivery", () => {
    const sale = { status: "shipped", events: [{ at: "2026-11-16T08:25", what: "Shipped" }] };
    const out = withDeliveryUpdate(sale, { order_id: 1, status: "out_for_delivery", happened_at: "2026-11-17T12:30:00Z", city: "Toronto", province: "ON" }, "America/Toronto")!;
    expect(out).toMatchObject({ delivery: "Out for delivery" });
    expect(out.events!.at(-1)).toEqual({ at: "2026-11-17T07:30", what: "Out for delivery · Toronto ON", who: "Shopify" });
    const done = withDeliveryUpdate(out, { order_id: 1, status: "delivered", happened_at: "2026-11-17T14:05:00Z" }, "America/Toronto")!;
    expect(done).toMatchObject({ delivery: "Delivered", deliveredAt: "2026-11-17T09:05" });
    expect(withDeliveryUpdate(done, { order_id: 1, status: "delivered", happened_at: "2026-11-17T14:05:00Z" }, "America/Toronto")).toBeNull(); // repeated
    expect(withDeliveryUpdate(done, { order_id: 1, status: "label_printed" }, "America/Toronto")).toBeNull();
  });

  it("sends what's available: on hand minus open orders, and how many bundles can be made", () => {
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    const free = availableNow(products, [sale]);
    expect(free.get("BKD-0009")).toBe(23);
    expect(free.get("BKD-0006")).toBe(7);
    expect(free.get("BKD-0020")).toBe(2);

    const variants = [
      { sku: "bkd-0009", inventoryItem: { id: "I1", tracked: true } },
      { sku: "", barcode: "062000412375", inventoryItem: { id: "I2", tracked: true } },
      { sku: "BKD-0020", inventoryItem: { id: "I3", tracked: true } },
      { sku: "PKG-0106", inventoryItem: { id: "I4", tracked: false } },
      { sku: "NOPE", inventoryItem: { id: "I5", tracked: true } },
    ];
    expect(pushPlan(variants, products, free, { I1: 23 })).toEqual({
      matched: 3,
      send: [
        { inventoryItemId: "I2", quantity: 7 },
        { inventoryItemId: "I3", quantity: 2 },
      ],
    });
  });
});

describe("Products linked by importing from Shopify", () => {
  const linked: StockProduct[] = [
    { id: "CRO-1", name: "Butter croissant", unit: "pcs", loc: "Front counter", unitCost: 1.2, qty: 12, shopify: { variant: "4401", item: "gid://shopify/InventoryItem/9" } },
    ...products,
  ];

  it("matches order lines by their Shopify variant first, even with a different SKU", () => {
    const o: ShopifyOrder = { ...order, line_items: [{ id: 9, title: "Croissant", variant_title: null, sku: "OLD-SKU", variant_id: 4401, quantity: 2, price: "3.75" }] };
    const { sale, unmatched } = salesOrderFrom(o, linked, "America/Toronto");
    expect(sale.lines).toEqual([{ productId: "CRO-1", name: "Butter croissant", qty: 2, price: 3.75 }]);
    expect(unmatched).toEqual([]);
  });

  it("sends stock to the linked inventory item whatever its SKU says", () => {
    const free = availableNow(linked, []);
    const plan = pushPlan([{ sku: "", inventoryItem: { id: "gid://shopify/InventoryItem/9", tracked: true } }], linked, free, {});
    expect(plan).toEqual({ matched: 1, send: [{ inventoryItemId: "gid://shopify/InventoryItem/9", quantity: 12 }] });
  });

  it("flattens Shopify's products into one list of variants", () => {
    const level = (n: number) => ({ quantities: [{ quantity: n }] });
    const items = flattenProducts([
      {
        legacyResourceId: "100", title: " Sourdough ", productType: "Bread", hasOnlyDefaultVariant: true,
        variants: { nodes: [{ legacyResourceId: "1", title: "Default Title", sku: " BRD-1 ", barcode: "", price: "8.50", inventoryItem: { id: "I1", tracked: true, unitCost: { amount: "2.10" }, inventoryLevel: level(14) } }] },
      },
      {
        legacyResourceId: "200", title: "Tote bag", productType: "", hasOnlyDefaultVariant: false,
        variants: {
          nodes: [
            { legacyResourceId: "2", title: "Blue", sku: null, barcode: "062000412375", price: "12.00", inventoryItem: { id: "I2", tracked: true, unitCost: null, inventoryLevel: level(-3) } },
            { legacyResourceId: "3", title: "Red", sku: "", price: "12.00", inventoryItem: { id: "I3", tracked: false, inventoryLevel: null } },
          ],
        },
      },
    ]);
    expect(items).toEqual([
      { variant: "1", item: "I1", product: "Sourdough", productId: "100", sku: "BRD-1", type: "Bread", price: 8.5, cost: 2.1, onHand: 14, tracked: true },
      { variant: "2", item: "I2", product: "Tote bag", productId: "200", option: "Blue", barcode: "062000412375", price: 12, onHand: 0, tracked: true },
      { variant: "3", item: "I3", product: "Tote bag", productId: "200", option: "Red", price: 12, onHand: 0, tracked: false },
    ]);
  });
});

describe("Shopify webhooks and connecting", () => {
  const env: Env = { ASSETS: { fetch: async () => new Response() }, SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pub", SUPABASE_SERVICE_KEY: "service", SHOPIFY_CLIENT_ID: "client", SHOPIFY_CLIENT_SECRET: SECRET };
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const conn = { business_id: "biz-1", shop: "maple-bakery.myshopify.com", shop_name: "Maple", time_zone: "America/Toronto", access_token: "tok", refresh_token: "r", expires_at: later, location_id: "gid://shopify/Location/1", unmatched: [], pushed: {}, matched: 0, last_order_at: null, last_push_at: null, connected_at: later };
  afterEach(() => vi.unstubAllGlobals());

  function fakeServers(calls: { url: string; method: string; body?: unknown }[], sale: unknown = null, insertStatus = 201, plan = "active") {
    return vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.startsWith("https://db.test/rest/v1/subscriptions")) return new Response(JSON.stringify(plan ? [{ business_id: "biz-1", source: "stripe", status: plan }] : []));
      if (url.startsWith("https://db.test/rest/v1/shopify_connections")) return new Response(method === "GET" ? JSON.stringify([conn]) : null, { status: 200 });
      if (url.includes("collection=eq.products")) return new Response(JSON.stringify(products.map(({ id, ...data }) => ({ id, data }))));
      if (url.includes("collection=eq.sales") && method === "GET") return new Response(JSON.stringify(sale ? [{ data: sale }] : []));
      if (url.startsWith("https://db.test/rest/v1/records") && method === "PATCH") return new Response(null, { status: 204 });
      if (url === "https://db.test/rest/v1/records") return new Response(null, { status: insertStatus });
      return new Response("unexpected " + url, { status: 500 });
    });
  }

  const hook = async (topic: string, body: unknown, signature?: string) => {
    const raw = JSON.stringify(body);
    return handleShopify(
      new Request("https://stavoz.app/api/shopify/webhook", {
        method: "POST",
        body: raw,
        headers: { "x-shopify-topic": topic, "x-shopify-shop-domain": conn.shop, "x-shopify-hmac-sha256": signature ?? (await mac(raw, "b64")) },
      }),
      env
    );
  };

  it("adds a new Shopify order to the business's orders, to pack", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal("fetch", fakeServers(calls));
    expect(await (await hook("orders/create", order)).json()).toEqual({ ok: true, lines: 3, unmatched: 1 });
    const insert = calls.find((c) => c.url === "https://db.test/rest/v1/records")!;
    expect(insert.body).toEqual([expect.objectContaining({ business_id: "biz-1", collection: "sales", id: "shopify-5814793224359", data: expect.objectContaining({ status: "toPack", number: "#1042" }) })]);
    const patch = calls.find((c) => c.url.startsWith("https://db.test/rest/v1/shopify_connections") && c.method === "PATCH")!;
    expect(patch.body).toMatchObject({ unmatched: [{ name: "Tote bag, Blue", sku: "TOTE-1", at: "2026-11-16T09:14" }] });
  });

  it("on Free, leaves new orders alone: syncing with Shopify is Pro", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal("fetch", fakeServers(calls, null, 201, ""));
    expect(await (await hook("orders/create", order)).json()).toEqual({ ok: true, paused: true });
    expect(calls.some((c) => c.url.includes("/records") && c.method === "POST")).toBe(false);
  });

  it("does nothing twice when Shopify repeats an order", async () => {
    vi.stubGlobal("fetch", fakeServers([], null, 409));
    expect(await (await hook("orders/create", order)).json()).toEqual({ ok: true, duplicate: true });
  });

  it("refuses a webhook that isn't signed with the app's secret", async () => {
    const fetch = fakeServers([]);
    vi.stubGlobal("fetch", fetch);
    expect((await hook("orders/create", order, "bad")).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ships an order fulfilled in Shopify, taking its stock out", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, sale));
    const res = await hook("orders/fulfilled", { ...order, fulfillments: [{ tracking_company: "Canada Post", tracking_number: "7023" }] });
    expect(await res.json()).toEqual({ ok: true, shipped: true, recorded: 3 });
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))!;
    expect(saved.body).toMatchObject({ data: { status: "shipped", carrier: "Canada Post", tracking: "7023" } });
    expect((saved.body as { data: { events: { what: string }[] } }).data.events.map((e) => e.what)).toEqual(["Ordered on Shopify", "Shipped with Canada Post · 7023"]);
  });

  it("marks an order delivered when Shopify says the parcel arrived", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "shipped" }));
    const res = await hook("fulfillment_events/create", { order_id: order.id, status: "delivered", happened_at: "2026-11-17T14:05:00Z", city: "Toronto" });
    expect(await res.json()).toEqual({ ok: true, delivery: "Delivered" });
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))!;
    expect(saved.body).toMatchObject({ data: { status: "shipped", deliveredAt: "2026-11-17T09:05", delivery: "Delivered" } });
  });

  it("leaves an order alone that was already shipped from Stavoz", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "shipped" }));
    expect(await (await hook("orders/fulfilled", order)).json()).toEqual({ ok: true });
    expect(calls.some((c) => c.url === "https://db.test/rest/v1/records")).toBe(false);
  });

  it("cancels an order cancelled in Shopify, and forgets the store when the app is removed", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, sale));
    expect(await (await hook("orders/cancelled", order)).json()).toEqual({ ok: true, cancelled: true });
    expect(await (await hook("app/uninstalled", { id: 1 })).json()).toEqual({ ok: true });
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("shopify_connections"))).toBe(true);
  });

  it("only accepts a return link signed by Shopify, for the store that was asked", async () => {
    vi.stubGlobal("fetch", fakeServers([]));
    const state = await makeState("biz-1 maple-bakery.myshopify.com", SECRET);
    const params = new URLSearchParams({ code: "abc", shop: "other-store.myshopify.com", state, timestamp: "1" });
    const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
    params.set("hmac", await mac(sorted, "hex"));
    const res = await handleShopify(new Request(`https://stavoz.app/api/shopify/callback?${params}`), env);
    expect(res.headers.get("Location")).toBe("https://stavoz.app/settings?shopify=failed");
  });

  describe("finishing after Shopify installed the app its own way", () => {
    const launchFor = async (shop: string, timestamp = Math.floor(Date.now() / 1000)) => {
      const params = new URLSearchParams({ host: "abc", shop, timestamp: String(timestamp) });
      const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
      params.set("hmac", await mac(sorted, "hex"));
      return params.toString();
    };
    const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
    const call = (launch: string) =>
      handleShopify(new Request("https://stavoz.app/api/shopify/installed", { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify({ businessId: BIZ, launch }) }), env);

    function servers(clientCredentials: boolean, calls: { url: string; body?: unknown }[] = []) {
      return vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, body: init?.body });
        if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "u1" }));
        if (url.includes("/rest/v1/rpc/my_role")) return new Response(JSON.stringify("Owner"));
        if (url.includes("/admin/oauth/access_token")) return clientCredentials ? new Response(JSON.stringify({ access_token: "cc-token", expires_in: 86399 })) : new Response("nope", { status: 400 });
        if (url.includes("/graphql.json")) {
          const q = String(init?.body);
          if (q.includes("ianaTimezone")) return new Response(JSON.stringify({ data: { shop: { name: "Stavoz test", ianaTimezone: "America/Toronto" }, locations: { nodes: [{ id: "gid://shopify/Location/1", isActive: true, fulfillsOnlineOrders: true }] } } }));
          return new Response(JSON.stringify({ data: { webhookSubscriptionCreate: { userErrors: [] } } }));
        }
        if (url.includes("shopify_connections")) return new Response(init?.method === "GET" || !init?.method ? JSON.stringify([]) : null, { status: init?.method === "POST" ? 201 : 200 });
        return new Response("unexpected " + url, { status: 500 });
      });
    }

    it("connects a store in the app's own organization with the app's keys", async () => {
      const calls: { url: string; body?: unknown }[] = [];
      vi.stubGlobal("fetch", servers(true, calls));
      expect(await (await call(await launchFor("stavoz-test.myshopify.com"))).json()).toEqual({ result: "connected" });
      const token = calls.find((c) => c.url.includes("/admin/oauth/access_token"))!;
      expect(String(token.body)).toContain("grant_type=client_credentials");
      const saved = calls.find((c) => c.url.includes("shopify_connections?on_conflict"))!;
      expect(JSON.parse(String(saved.body))).toMatchObject({ business_id: BIZ, shop: "stavoz-test.myshopify.com", access_token: "cc-token", refresh_token: "" });
    });

    it("sends any other store to Shopify's permission page", async () => {
      vi.stubGlobal("fetch", servers(false));
      const { url } = (await (await call(await launchFor("someone-else.myshopify.com"))).json()) as { url: string };
      expect(url).toMatch(/^https:\/\/someone-else\.myshopify\.com\/admin\/oauth\/authorize\?client_id=client/);
    });

    it("refuses a launch link that wasn't signed by Shopify or is old", async () => {
      vi.stubGlobal("fetch", servers(true));
      expect((await call("shop=stavoz-test.myshopify.com&timestamp=1&hmac=bad")).status).toBe(400);
      expect((await call(await launchFor("stavoz-test.myshopify.com", Math.floor(Date.now() / 1000) - 3600))).status).toBe(400);
    });
  });
});
