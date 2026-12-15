// @vitest-environment node
import { availableNow, flattenProducts, handleShopify, refundChanges, refundTransactions, returnFrom, withReturn, type ReturnRecord, type SaleLine, type ShopifyReturnNode, isPickup, paymentMethod, shippingOf, withDeliveryUpdate, pushPlan, pushStock, type Connection, salesOrderFrom, shippedMovements, shopDomain, verifyCallback, verifyWebhook, type ShopifyOrder, type StockProduct } from "./shopify";
import { makeState, type Env } from "./shared";

// These tests are about paid plans, which start once the free beta is over
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-05-01T12:00:00Z") }));
afterEach(() => vi.useRealTimers());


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
      { productId: "BKD-0020", name: "Pastry gift box", qty: 1, price: 24, uid: "1" },
      { productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75, uid: "2" },
      { productId: "", name: "Tote bag, Blue", qty: 1, price: 12, uid: "3" },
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
        { inventoryItemId: "I2", quantity: 7, changeFrom: null },
        { inventoryItemId: "I3", quantity: 2, changeFrom: null },
      ],
      record: {},
      holds: {},
    });
  });

  describe("changing Shopify's stock safely", () => {
    const at = (n: number) => ({ quantities: [{ quantity: n }] });
    const item = (n?: number) => [{ sku: "BKD-0009", inventoryItem: { id: "I1", tracked: true, inventoryLevel: n === undefined ? null : at(n) } }];
    const free = new Map([["BKD-0009", 20]]);

    it("only changes Shopify's number if it is still what we saw", () => {
      expect(pushPlan(item(25), products, free, { I1: 25 }).send).toEqual([{ inventoryItemId: "I1", quantity: 20, changeFrom: 25 }]);
      expect(pushPlan(item(), products, free, {}).send).toEqual([{ inventoryItemId: "I1", quantity: 20, changeFrom: null }]);
    });

    it("just remembers a number Shopify already has", () => {
      expect(pushPlan(item(20), products, free, { I1: 25 })).toMatchObject({ send: [], record: { I1: 20 } });
    });

    it("waits one round when Shopify's number moved on its own, so a sale's order can arrive first", () => {
      // We sent 25; Shopify sold 3 (22) but that order isn't in Stavoz yet
      const first = pushPlan(item(22), products, free, { I1: 25 });
      expect(first).toMatchObject({ send: [], holds: { "hold:I1": 22 } });
      // Next round, nothing new happened in Shopify: send, still only if it's 22
      expect(pushPlan(item(22), products, free, { I1: 25, ...first.holds }).send).toEqual([{ inventoryItemId: "I1", quantity: 20, changeFrom: 22 }]);
      // Shopify moved again meanwhile: wait again
      expect(pushPlan(item(21), products, free, { I1: 25, ...first.holds })).toMatchObject({ send: [], holds: { "hold:I1": 21 } });
    });

    it("never waits on the first send to a store", () => {
      expect(pushPlan(item(40), products, free, {}).send).toEqual([{ inventoryItemId: "I1", quantity: 20, changeFrom: 40 }]);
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
    expect(sale.lines).toEqual([{ productId: "CRO-1", name: "Butter croissant", qty: 2, price: 3.75, uid: "9" }]);
    expect(unmatched).toEqual([]);
  });

  it("sends stock to the linked inventory item whatever its SKU says", () => {
    const free = availableNow(linked, []);
    const plan = pushPlan([{ sku: "", inventoryItem: { id: "gid://shopify/InventoryItem/9", tracked: true } }], linked, free, {});
    expect(plan).toMatchObject({ matched: 1, send: [{ inventoryItemId: "gid://shopify/InventoryItem/9", quantity: 12, changeFrom: null }] });
  });

  it("takes each variant's own picture, or else its product's", () => {
    const pic = (url: string) => ({ preview: { image: { url } } });
    const v = (id: string, media?: string) => ({ legacyResourceId: id, title: id, price: "1.00", ...(media && { media: { nodes: [pic(media)] } }), inventoryItem: { id: `I${id}`, tracked: true, inventoryLevel: null } });
    const items = flattenProducts([
      { legacyResourceId: "1", title: "Heater", hasOnlyDefaultVariant: false, featuredMedia: pic("https://cdn.shopify.com/heater.jpg"), variants: { nodes: [v("50W", "https://cdn.shopify.com/50w.jpg"), v("100W")] } },
      { legacyResourceId: "2", title: "Net", hasOnlyDefaultVariant: true, featuredMedia: null, variants: { nodes: [v("Default Title")] } },
    ]);
    expect(items.map((i) => i.image)).toEqual(["https://cdn.shopify.com/50w.jpg", "https://cdn.shopify.com/heater.jpg", undefined]);
  });

  it("passes on pictures from Shopify's image server only", async () => {
    const env = { ASSETS: { fetch: async () => new Response() }, SHOPIFY_CLIENT_ID: "c", SHOPIFY_CLIENT_SECRET: "s" } as unknown as Env;
    const get = (url: string) => handleShopify(new Request(`https://stavoz.app/api/shopify/image?url=${encodeURIComponent(url)}`), env);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } })));
    const ok = await get("https://cdn.shopify.com/s/files/1/a.jpg");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect((await get("https://evil.example/a.jpg")).status).toBe(400);
    expect((await get("http://cdn.shopify.com/a.jpg")).status).toBe(400);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })));
    expect((await get("https://cdn.shopify.com/s/files/1/page")).status).toBe(404);
    vi.unstubAllGlobals();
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

  const returnNode = (status = "REQUESTED"): ShopifyReturnNode => ({
    id: "gid://shopify/Return/77",
    name: "#1042-R1",
    status,
    createdAt: "2026-11-18T15:30:00Z",
    order: { legacyResourceId: String(order.id) },
    returnLineItems: { nodes: [{ quantity: 1, customerNote: "Wrong flavour", returnReasonNote: "", returnReasonDefinition: { name: "Not as described" }, fulfillmentLineItem: { lineItem: { id: "gid://shopify/LineItem/1", title: "Croissant" } } }] },
  });
  const withShopify = (calls: { url: string; method: string; body?: unknown }[], sale: unknown, shopify: (body: { query: string; variables: Record<string, unknown> }) => unknown) => {
    const db = fakeServers(calls, sale);
    return vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).includes("/oauth/access_token")) return new Response(JSON.stringify({ access_token: "tok2", refresh_token: "r2", expires_in: 86400 }));
      if (String(input).startsWith("https://maple-bakery.myshopify.com/")) {
        const body = JSON.parse(String(init!.body));
        calls.push({ url: String(input), method: "POST", body });
        return new Response(JSON.stringify({ data: shopify(body) }));
      }
      return db(input, init);
    });
  };

  it("shows a return the customer asked for on the order, with what's coming back and why", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", withShopify(calls, { ...sale, status: "shipped" }, () => ({ return: returnNode() })));
    const res = await hook("returns/request", { id: 77, admin_graphql_api_id: "gid://shopify/Return/77", status: "requested" });
    expect(await res.json()).toEqual({ ok: true, status: "requested" });
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))! as { body: { data: { returns: unknown[]; events: { what: string }[] } } };
    expect(saved.body.data.returns).toEqual([
      { id: "gid://shopify/Return/77", name: "#1042-R1", status: "requested", at: "2026-11-18T10:30", lines: [{ uid: "1", productId: "BKD-0020", name: "Pastry gift box", qty: 1, reason: "Not as described", note: "Wrong flavour" }] },
    ]);
    expect(saved.body.data.events.at(-1)!.what).toBe("Return requested · 1 item · Not as described");
  });

  it("approves and declines a return in Shopify, which emails the customer", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const biz = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
    const shopify = withShopify(calls, null, (b) => (b.query.includes("returnApproveRequest") ? { returnApproveRequest: { userErrors: [] } } : { returnDeclineRequest: { userErrors: [] } }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => (String(input).endsWith("/rpc/my_role") ? new Response(JSON.stringify("Owner")) : shopify(input, init)))
    );
    const ask = async (body: Record<string, unknown>) =>
      handleShopify(new Request("https://stavoz.app/api/shopify/return", { method: "POST", body: JSON.stringify({ businessId: biz, ...body }), headers: { Authorization: "Bearer t" } }), env);
    expect(await (await ask({ returnId: "gid://shopify/Return/77", answer: "approve", number: "#1042" })).json()).toEqual({ ok: true });
    const sent = () => calls.filter((c) => c.url.includes("/graphql.json")).at(-1)!.body;
    expect(sent()).toMatchObject({ variables: { input: { id: "gid://shopify/Return/77", notifyCustomer: true } } });
    expect(await (await ask({ returnId: "gid://shopify/Return/77", answer: "decline", note: "Opened food can't come back" })).json()).toEqual({ ok: true });
    expect(sent()).toMatchObject({ variables: { input: { id: "gid://shopify/Return/77", declineReason: "OTHER", notifyCustomer: true, declineNote: "Opened food can't come back" } } });
    expect((await ask({ returnId: "77", answer: "approve" })).status).toBe(400);
  });

  it("works out a return's refund in Shopify, then refunds it and closes the return", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const biz = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
    const m = (amount: string) => ({ presentmentMoney: { amount, currencyCode: "CAD" } });
    const outcome = (amount: string) => ({ financialTransfer: { amount: m(amount), suggestedTransactions: [{ amountSet: m(amount), parentTransaction: { id: "gid://shopify/OrderTransaction/9" } }] } });
    let status = "OPEN";
    const shopify = withShopify(calls, null, (b) => {
      if (b.query.includes("returnProcess")) return { returnProcess: { return: { id: "r", status: "OPEN" }, userErrors: [] } };
      if (b.query.includes("returnClose")) return ((status = "CLOSED"), { returnClose: { return: { id: "r", status }, userErrors: [] } });
      if (b.query.includes("suggestedFinancialOutcome")) return { return: { withShipping: outcome("28.98"), itemsOnly: outcome("18.98") } };
      return { return: { status, returnLineItems: { nodes: [{ id: "gid://shopify/ReturnLineItem/5", quantity: 2 }] } } };
    });
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => (String(input).endsWith("/rpc/my_role") ? new Response(JSON.stringify("Owner")) : shopify(input, init))));
    const ask = async (body: Record<string, unknown>) =>
      handleShopify(new Request("https://stavoz.app/api/shopify/return", { method: "POST", body: JSON.stringify({ businessId: biz, returnId: "gid://shopify/Return/77", ...body }), headers: { Authorization: "Bearer t" } }), env);
    expect(await (await ask({ answer: "quote" })).json()).toEqual({ ok: true, items: 18.98, shipping: 10, currency: "CAD" });
    const asked = calls.filter((c) => c.url.includes("/graphql.json")).at(-1)!.body as { variables: { lines: unknown } };
    expect(asked.variables.lines).toEqual([{ returnLineItemId: "gid://shopify/ReturnLineItem/5", quantity: 2 }]);

    expect(await (await ask({ answer: "refund", shipping: false, number: "#1011" })).json()).toEqual({ ok: true, amount: 18.98, currency: "CAD" });
    const processed = calls.find((c) => (c.body as { query?: string })?.query?.includes("returnProcess"))!.body as { variables: { input: unknown } };
    expect(processed.variables.input).toEqual({
      returnId: "gid://shopify/Return/77",
      returnLineItems: [{ id: "gid://shopify/ReturnLineItem/5", quantity: 2 }],
      refundShipping: { fullRefund: false },
      notifyCustomer: true,
      financialTransfer: { issueRefund: { orderTransactions: [{ parentId: "gid://shopify/OrderTransaction/9", transactionAmount: { amount: "18.98", currencyCode: "CAD" } }] } },
    });
    expect(calls.some((c) => (c.body as { query?: string })?.query?.includes("returnClose"))).toBe(true);
    // Already processed in Shopify: nothing is refunded twice
    const before = calls.length;
    expect(await (await ask({ answer: "refund", shipping: true })).json()).toEqual({ ok: true, amount: 0, already: true });
    expect(calls.slice(before).some((c) => (c.body as { query?: string })?.query?.includes("returnProcess"))).toBe(false);
  });

  it("puts a return label bought in Stavoz on the approved return, and takes what the customer pays off the refund", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const biz = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
    const shopify = withShopify(calls, null, (b) => {
      if (b.query.includes("returnApproveRequest")) return { returnApproveRequest: { userErrors: [] } };
      if (b.query.includes("reverseFulfillmentOrders")) return { return: { reverseFulfillmentOrders: { nodes: [{ id: "gid://shopify/ReverseFulfillmentOrder/3" }] } } };
      return { reverseDeliveryCreateWithShipping: { reverseDelivery: { id: "d" }, userErrors: [] } };
    });
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => (String(input).endsWith("/rpc/my_role") ? new Response(JSON.stringify("Owner")) : shopify(input, init))));
    const res = await handleShopify(
      new Request("https://stavoz.app/api/shopify/return", {
        method: "POST",
        body: JSON.stringify({ businessId: biz, returnId: "gid://shopify/Return/77", answer: "approve", label: { url: "https://easypost-files.s3.amazonaws.com/l.png", tracking: "7023", trackingUrl: "https://track.easypost.com/x" } }),
        headers: { Authorization: "Bearer t" },
      }),
      env
    );
    expect(await res.json()).toEqual({ ok: true, labelSent: true });
    const sent = calls.filter((c) => c.url.includes("/graphql.json")).at(-1)!.body as { variables: unknown };
    expect(sent.variables).toEqual({ rfo: "gid://shopify/ReverseFulfillmentOrder/3", label: { fileUrl: "https://easypost-files.s3.amazonaws.com/l.png" }, tracking: { number: "7023", url: "https://track.easypost.com/x" } });
  });

  it("takes the customer's label off the last payment first, never below nothing", () => {
    const m = (amount: string) => ({ presentmentMoney: { amount, currencyCode: "CAD" } });
    const outcome = { financialTransfer: { amount: m("28.98"), suggestedTransactions: [{ amountSet: m("20.00"), parentTransaction: { id: "a" } }, { amountSet: m("8.98"), parentTransaction: { id: "b" } }] } };
    expect(refundTransactions(outcome, 12.4).map((t) => [t.parentId, t.transactionAmount.amount])).toEqual([["a", "16.58"]]);
    expect(refundTransactions(outcome, 5).map((t) => [t.parentId, t.transactionAmount.amount])).toEqual([["a", "20.00"], ["b", "3.98"]]);
    expect(refundTransactions(outcome, 50)).toEqual([]);
  });

  it("leaves an order alone that was already shipped from Stavoz", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(order, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "shipped" }));
    expect(await (await hook("orders/fulfilled", order)).json()).toEqual({ ok: true });
    expect(calls.some((c) => c.url === "https://db.test/rest/v1/records")).toBe(false);
  });

  const pickupOrder = { ...order, shipping_address: null, shipping_lines: [{ title: "Pickup in store", code: "Pickup in store" }] };

  it("knows a pickup order from a shipped one", () => {
    expect(isPickup(pickupOrder)).toBe(true);
    expect(isPickup({ shipping_address: null, shipping_lines: [{ title: "Shop location", code: null }] })).toBe(true);
    expect(isPickup({ shipping_address: { city: "Toronto" }, shipping_lines: [{ title: "Standard", code: "Standard" }] })).toBe(false);
    expect(isPickup({ shipping_address: null, shipping_lines: [] })).toBe(false);
  });

  it("a pickup order fulfilled in Shopify is picked up: delivered, with its stock out", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(pickupOrder, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "packed" }));
    expect(await (await hook("orders/fulfilled", pickupOrder)).json()).toEqual({ ok: true, shipped: true, recorded: 3, pickedUp: true });
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))!;
    expect(saved.body).toMatchObject({ data: { status: "shipped", delivery: "Picked up", deliveredAt: expect.any(String) } });
    expect((saved.body as { data: { events: { what: string }[] } }).data.events.at(-1)!.what).toBe("Picked up");
  });

  it("a pickup order already marked shipped in Stavoz becomes picked up, without taking stock out twice", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom(pickupOrder, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "shipped" }));
    expect(await (await hook("orders/fulfilled", pickupOrder)).json()).toEqual({ ok: true, pickedUp: true });
    expect(calls.some((c) => c.url === "https://db.test/rest/v1/records")).toBe(false);
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))!;
    expect(saved.body).toMatchObject({ data: { delivery: "Picked up", deliveredAt: expect.any(String) } });
  });

  it("keeps how the order is delivered and paid, and how to reach the customer", () => {
    const { sale } = salesOrderFrom(
      { ...pickupOrder, shipping_lines: [{ title: "Shop location", code: "Pickup in store" }], phone: "+14165550199", email: "c@example.com", financial_status: "pending", payment_gateway_names: ["Cash on Delivery (COD)"] },
      products,
      "America/Toronto"
    );
    expect(sale).toMatchObject({ phone: "+14165550199", email: "c@example.com", shipping: { kind: "pickup", name: "Store pickup", place: "Shop location" }, payment: { method: "Cash on delivery", paid: false } });
    expect(salesOrderFrom({ ...order, shipping_lines: [{ title: "Standard" }], financial_status: "paid", payment_gateway_names: ["shopify_payments"] }, products, "America/Toronto").sale).toMatchObject({
      shipping: { kind: "ship", name: "Standard" },
      payment: { method: "Card", paid: true },
    });
    expect(salesOrderFrom(order, products, "America/Toronto").sale).not.toHaveProperty("payment");
    expect(salesOrderFrom({ ...order, test: true, shipping_lines: [{ title: "Standard", price: "10.00" }] }, products, "America/Toronto").sale).toMatchObject({ test: true, shipping: { kind: "ship", name: "Standard", charged: 10 } });
    expect(salesOrderFrom({ ...order, shipping_address: { ...order.shipping_address, country_code: "CA", phone: "416 555 0199" } }, products, "America/Toronto").sale.shipTo).toEqual({
      name: "Priya Raman",
      street1: "88 Queen St E",
      city: "Toronto",
      state: "ON",
      zip: "M5C 1S6",
      country: "CA",
      phone: "416 555 0199",
    });
  });

  it("says payment and delivery in plain words", () => {
    expect(paymentMethod(["bogus"])).toBe("Test payment");
    expect(paymentMethod(["gift_card", "manual"])).toBe("Manual payment");
    expect(paymentMethod([])).toBeUndefined();
    expect(shippingOf({ shipping_address: null, shipping_lines: [{ title: "Pickup in store", code: "Pickup in store" }] })).toEqual({ kind: "pickup", name: "Store pickup" });
  });

  it("marks an order paid when Shopify says the payment came in", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const { sale } = salesOrderFrom({ ...pickupOrder, financial_status: "pending", payment_gateway_names: ["Cash on Delivery (COD)"] }, products, "America/Toronto");
    vi.stubGlobal("fetch", fakeServers(calls, { ...sale, status: "shipped" }));
    expect(await (await hook("orders/paid", { ...pickupOrder, financial_status: "paid", payment_gateway_names: ["Cash on Delivery (COD)"] })).json()).toEqual({ ok: true, paid: true });
    const saved = calls.find((c) => c.method === "PATCH" && c.url.includes("collection=eq.sales"))!;
    expect(saved.body).toMatchObject({ data: { status: "shipped", payment: { method: "Cash on delivery", paid: true } } });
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
    expect(res.headers.get("Location")).toBe("https://stavoz.app/settings/apps?shopify=failed");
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

describe("Sending stock to Shopify", () => {
  const env = { SUPABASE_URL: "https://db.example", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SERVICE_KEY: "k", SHOPIFY_CLIENT_ID: "c", SHOPIFY_CLIENT_SECRET: "s" } as Env;
  const conn = (pushed: Record<string, number>) =>
    ({ business_id: "b1", shop: "maple.myshopify.com", access_token: "t", refresh_token: "r", expires_at: "2999-01-01T00:00:00Z", location_id: "gid://shopify/Location/1", pushed, matched: 0 }) as unknown as Connection;

  async function run(pushed: Record<string, number>, shopifyNow: number, answer: { code: string; message: string }[]) {
    const sets: { quantities: unknown[] }[] = [];
    let saved: { pushed: Record<string, number> } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const reply = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
        if (url.includes("/subscriptions?")) return reply([{ status: "active" }]);
        if (url.includes("collection=eq.products")) return reply([{ id: "CRO-1", data: { name: "Croissant", unit: "pcs", loc: "Front", unitCost: 1, qty: 12 } }]);
        if (url.includes("collection=eq.sales")) return reply([]);
        if (url.includes("/graphql.json")) {
          const body = JSON.parse(String(init!.body));
          if (body.query.includes("inventorySetQuantities")) return (sets.push(body.variables.input), reply({ data: { inventorySetQuantities: { userErrors: answer } } }));
          expect(body.variables.loc).toBe("gid://shopify/Location/1");
          return reply({ data: { productVariants: { nodes: [{ sku: "CRO-1", inventoryItem: { id: "I1", tracked: true, inventoryLevel: { quantities: [{ quantity: shopifyNow }] } } }], pageInfo: { hasNextPage: false } } } });
        }
        if (url.includes("/shopify_connections?") && init?.method === "PATCH") return ((saved = JSON.parse(String(init.body))), new Response(null, { status: 204 }));
        return reply([]);
      }),
    );
    const result = await pushStock(env, conn(pushed));
    vi.unstubAllGlobals();
    return { result, sets, saved: saved! };
  }

  it("sends the change with Shopify's current number as the check, and remembers it", async () => {
    const { result, sets, saved } = await run({ I1: 15, webhooks: 3 }, 15, []);
    expect(sets[0].quantities).toEqual([{ inventoryItemId: "I1", locationId: "gid://shopify/Location/1", quantity: 12, changeFromQuantity: 15 }]);
    expect(result).toEqual({ sent: 1, matched: 1 });
    expect(saved.pushed).toMatchObject({ I1: 12 });
  });

  it("leaves it for the next round when Shopify's number moved just then", async () => {
    const { result, saved } = await run({ I1: 15, webhooks: 3 }, 15, [{ code: "CHANGE_FROM_QUANTITY_STALE", message: "The compare quantity is stale" }]);
    expect(result).toEqual({ sent: 0, matched: 1 });
    expect(saved.pushed.I1).toBe(15);
  });

  it("still reports other problems", async () => {
    await expect(run({ I1: 15, webhooks: 3 }, 15, [{ code: "INVALID_LOCATION", message: "Location not found" }])).rejects.toThrow("Location not found");
    vi.unstubAllGlobals();
  });
});

describe("which Shopify location Stavoz keeps stock at", () => {
  const env: Env = { ASSETS: { fetch: async () => new Response() }, SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pub", SUPABASE_SERVICE_KEY: "service", SHOPIFY_CLIENT_ID: "client", SHOPIFY_CLIENT_SECRET: SECRET };
  const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
  const later = new Date(Date.UTC(2027, 5, 1)).toISOString();
  const conn = { business_id: BIZ, shop: "stavoz-test.myshopify.com", shop_name: "Test", time_zone: "America/Toronto", access_token: "tok", refresh_token: "r", expires_at: later, location_id: "gid://shopify/Location/2", unmatched: [], pushed: { webhooks: 3, "gid://shopify/InventoryItem/9": 4 }, matched: 1, last_order_at: null, last_push_at: null, connected_at: later };
  const places = [
    { id: "gid://shopify/Location/1", name: "Shop location", fulfillsOnlineOrders: true },
    { id: "gid://shopify/Location/2", name: "My Custom Location", fulfillsOnlineOrders: true },
  ];
  const call = (path: string, body: Record<string, string>, role = "Owner", calls: { url: string; method: string; body?: unknown }[] = []) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.includes("/rest/v1/rpc/my_role")) return new Response(JSON.stringify(role));
        if (url.includes("/graphql.json")) return new Response(JSON.stringify({ data: { locations: { nodes: places } } }));
        if (url.includes("shopify_connections")) return new Response(method === "GET" ? JSON.stringify([conn]) : null, { status: 200 });
        if (url.includes("subscriptions")) return new Response("[]"); // Free after the beta: nothing is sent
        return new Response("unexpected " + url, { status: 500 });
      })
    );
    return handleShopify(new Request(`https://stavoz.app/api/shopify/${path}`, { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify({ businessId: BIZ, ...body }) }), env);
  };
  beforeEach(() => vi.useFakeTimers({ now: new Date(Date.UTC(2027, 4, 1)), toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lists the store's locations and the one in use", async () => {
    expect(await (await call("locations", {})).json()).toEqual({ current: "gid://shopify/Location/2", locations: places });
  });

  it("moves to another location and starts sending afresh", async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    const res = await call("location", { locationId: "gid://shopify/Location/1" }, "Owner", calls);
    expect(res.status).toBe(200);
    const saved = calls.find((c) => c.url.includes("shopify_connections") && c.method === "PATCH")!;
    expect(saved.body).toEqual({ location_id: "gid://shopify/Location/1", pushed: { webhooks: 3 } });
  });

  it("only owners and managers choose, and only an active location", async () => {
    expect((await call("location", { locationId: "gid://shopify/Location/1" }, "Staff")).status).toBe(403);
    expect((await call("location", { locationId: "gid://shopify/Location/99" })).status).toBe(400);
  });
});

describe("telling Shopify a pickup order is ready, or picked up", () => {
  const env: Env = { ASSETS: { fetch: async () => new Response() }, SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pub", SUPABASE_SERVICE_KEY: "service", SHOPIFY_CLIENT_ID: "client", SHOPIFY_CLIENT_SECRET: SECRET };
  const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
  const later = new Date(Date.UTC(2027, 5, 1)).toISOString();
  const conn = { business_id: BIZ, shop: "stavoz-test.myshopify.com", shop_name: "Test", time_zone: "America/Toronto", access_token: "tok", refresh_token: "r", expires_at: later, location_id: "gid://shopify/Location/1", unmatched: [], pushed: {}, matched: 1, last_order_at: null, last_push_at: null, connected_at: later };
  const run = async (step: string, shopify: (query: string) => unknown, extra: Record<string, string> = {}) => {
    const sent: { query: string; variables: Record<string, unknown> }[] = [];
    const logs: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/rest/v1/rpc/my_role")) return new Response(JSON.stringify("Staff"));
        if (url.includes("shopify_log")) return (logs.push(JSON.parse(String(init!.body))), new Response(null, { status: 201 }));
        if (url.includes("shopify_connections")) return new Response(JSON.stringify([conn]));
        if (url.includes("/graphql.json")) {
          const body = JSON.parse(String(init!.body));
          sent.push(body);
          return new Response(JSON.stringify(shopify(body.query)));
        }
        return new Response("unexpected " + url, { status: 500 });
      })
    );
    const res = await handleShopify(new Request("https://stavoz.app/api/shopify/fulfil", { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify({ businessId: BIZ, orderId: "5814793224359", step, ...extra }) }), env);
    return { res, data: (await res.json()) as Record<string, unknown>, sent, logs };
  };
  const orders = {
    data: {
      order: {
        fulfillmentOrders: {
          nodes: [
            { id: "gid://shopify/FulfillmentOrder/1", status: "OPEN", deliveryMethod: { methodType: "PICK_UP" } },
            { id: "gid://shopify/FulfillmentOrder/2", status: "CLOSED", deliveryMethod: { methodType: "PICK_UP" } },
          ],
        },
      },
    },
  };
  beforeEach(() => vi.useFakeTimers({ now: new Date(Date.UTC(2027, 4, 1)), toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("marks the open pickup ready, which emails the customer", async () => {
    const { data, sent } = await run("ready", (q) => (q.includes("fulfillmentOrders") ? orders : { data: { fulfillmentOrderLineItemsPreparedForPickup: { userErrors: [] } } }));
    expect(data).toEqual({ ok: true, done: 1 });
    expect(sent[1].variables).toEqual({ input: { lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/1" }] } });
  });

  it("fulfils it when picked up, without another email", async () => {
    const { data, sent } = await run("pickedUp", (q) => (q.includes("fulfillmentOrders") ? orders : { data: { fulfillmentCreate: { userErrors: [] } } }));
    expect(data).toEqual({ ok: true, done: 1 });
    expect(sent[1].variables).toEqual({ fulfillment: { lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/1" }], notifyCustomer: false } });
  });

  it("fulfils a shipped order with its tracking, and Shopify emails the customer", async () => {
    const shipping = { data: { order: { fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", deliveryMethod: { methodType: "SHIPPING" } }] } } } };
    const { data, sent } = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? shipping : { data: { fulfillmentCreate: { userErrors: [] } } }), { carrier: "DHL", tracking: " 1234 " });
    expect(data).toEqual({ ok: true, done: 1 });
    expect(sent[1].variables).toEqual({
      fulfillment: { lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/7" }], trackingInfo: { company: "DHL Express", number: "1234" }, notifyCustomer: true },
    });
    const own = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? shipping : { data: { fulfillmentCreate: { userErrors: [] } } }), { carrier: "Our own delivery" });
    expect(own.sent[1].variables).not.toHaveProperty("fulfillment.trackingInfo");
    const quiet = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? shipping : { data: { fulfillmentCreate: { userErrors: [] } } }), { carrier: "UPS", notify: "no" });
    expect(quiet.sent[1].variables).toMatchObject({ fulfillment: { notifyCustomer: false } });
  });

  it("always fulfils a shipped order; a test label's tracking goes only to test orders and development stores", async () => {
    const orderWith = (test: boolean) => ({ data: { order: { test, fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/7", status: "OPEN", deliveryMethod: { methodType: "SHIPPING" } }] } } } });
    const created = { data: { fulfillmentCreate: { userErrors: [] } } };
    const store = (dev: boolean) => ({ data: { shop: { plan: { partnerDevelopment: dev } } } });
    const label = { carrier: "Canada Post", tracking: "EZ123", url: "https://track.easypost.com/x", testLabel: "yes" };
    // A test payment: tracking and email as normal
    const testOrder = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? orderWith(true) : created), label);
    expect(testOrder.data).toEqual({ ok: true, done: 1 });
    expect(testOrder.sent[1].variables).toMatchObject({ fulfillment: { trackingInfo: { company: "Canada Post", number: "EZ123", url: "https://track.easypost.com/x" }, notifyCustomer: true } });
    // Cash on delivery on a development store: a test too
    const dev = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? orderWith(false) : q.includes("partnerDevelopment") ? store(true) : created), label);
    expect(dev.data).toEqual({ ok: true, done: 1 });
    expect(dev.sent[2].variables).toMatchObject({ fulfillment: { trackingInfo: { number: "EZ123" }, notifyCustomer: true } });
    // A real order on a real store: still fulfilled, without the made-up tracking or an email
    const real = await run("shipped", (q) => (q.includes("fulfillmentOrders") ? orderWith(false) : q.includes("partnerDevelopment") ? store(false) : created), label);
    expect(real.data).toEqual({ ok: true, done: 1, withoutTracking: true });
    expect(real.sent[2].variables).toEqual({ fulfillment: { lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/7" }], notifyCustomer: false } });
  });

  it("marks the order paid in Shopify, and is fine if it already was", async () => {
    const { data, sent } = await run("paid", () => ({ data: { orderMarkAsPaid: { userErrors: [] } } }));
    expect(data).toEqual({ ok: true, done: 1 });
    expect(sent[0].variables).toEqual({ input: { id: "gid://shopify/Order/5814793224359" } });
    expect((await run("paid", () => ({ data: { orderMarkAsPaid: { userErrors: [{ message: "Order is already fully paid" }] } } }))).data).toEqual({ ok: true, done: 0, already: true });
  });

  it("says why when Shopify has nothing to fulfil, instead of skipping quietly, and records it", async () => {
    const held = { data: { order: { displayFulfillmentStatus: "UNFULFILLED", fulfillments: [], fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/7", status: "ON_HOLD", deliveryMethod: { methodType: "SHIPPING" } }] } } } };
    const { res, data, logs } = await run("shipped", () => held, { number: "#1006", carrier: "Canada Post", tracking: "7023" });
    expect(res.status).toBe(409);
    expect(String(data.error)).toContain("on hold");
    expect(logs[0]).toMatchObject({ business_id: BIZ, direction: "out", kind: "shipped", order_name: "#1006", what: "Shipped · Canada Post · 7023", ok: false });
    const done = { data: { order: { displayFulfillmentStatus: "FULFILLED", fulfillments: [{ id: "f", status: "SUCCESS" }], fulfillmentOrders: { nodes: [{ id: "x", status: "CLOSED" }] } } } };
    const again = await run("shipped", () => done);
    expect(again.data).toEqual({ ok: true, done: 0, already: true });
    expect(again.logs[0]).toMatchObject({ ok: true, answer: "It was already fulfilled in Shopify" });
  });

  it("marks a shipped order delivered", async () => {
    const shipped = { data: { order: { test: true, displayFulfillmentStatus: "FULFILLED", fulfillments: [{ id: "gid://shopify/Fulfillment/9", status: "SUCCESS" }], fulfillmentOrders: { nodes: [{ id: "x", status: "CLOSED" }] } } } };
    const { data, sent } = await run("delivered", (q) => (q.includes("fulfillmentOrders") ? shipped : { data: { fulfillmentEventCreate: { userErrors: [] } } }));
    expect(data).toEqual({ ok: true, done: 1, fulfilledFirst: false });
    expect(sent[1].variables).toEqual({ fulfillmentEvent: { fulfillmentId: "gid://shopify/Fulfillment/9", status: "DELIVERED", happenedAt: "2027-05-01T00:00:00.000Z" } });
  });

  it("fulfils first, with the tracking, when Shopify never heard it shipped, then marks it delivered", async () => {
    let fulfilled = false;
    const look = () => ({
      data: {
        order: {
          test: true,
          displayFulfillmentStatus: fulfilled ? "FULFILLED" : "UNFULFILLED",
          fulfillments: fulfilled ? [{ id: "gid://shopify/Fulfillment/3", status: "SUCCESS" }] : [],
          fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/7", status: fulfilled ? "CLOSED" : "OPEN", deliveryMethod: { methodType: "SHIPPING" } }] },
        },
      },
    });
    const { data, sent } = await run(
      "delivered",
      (q) => (q.includes("fulfillmentOrders") ? look() : q.includes("fulfillmentCreate") ? ((fulfilled = true), { data: { fulfillmentCreate: { userErrors: [] } } }) : { data: { fulfillmentEventCreate: { userErrors: [] } } }),
      { carrier: "Canada Post", tracking: "7023", testLabel: "yes" }
    );
    expect(data).toEqual({ ok: true, done: 1, fulfilledFirst: true });
    expect(sent[1].variables).toEqual({ fulfillment: { lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/7" }], trackingInfo: { company: "Canada Post", number: "7023" }, notifyCustomer: false } });
    expect(sent[3].variables).toMatchObject({ fulfillmentEvent: { fulfillmentId: "gid://shopify/Fulfillment/3", status: "DELIVERED" } });
  });

  it("asks to reconnect when the store hasn't allowed it yet", async () => {
    const { res, data } = await run("ready", () => ({ errors: [{ message: "Access denied for fulfillmentOrders field. Required access: `read_merchant_managed_fulfillment_orders`" }] }));
    expect(res.status).toBe(409);
    expect(String(data.error)).toContain("Disconnect Shopify, then Connect Shopify again");
  });
});

describe("telling the owner when Shopify won't send orders", () => {
  const env: Env = {
    ASSETS: { fetch: async () => new Response() },
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "pub",
    SUPABASE_SERVICE_KEY: "service",
    SHOPIFY_CLIENT_ID: "client",
    SHOPIFY_CLIENT_SECRET: SECRET,
  };
  const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
  const later = new Date(Date.UTC(2027, 5, 1)).toISOString();
  const connWith = (pushed: Record<string, number>) => ({
    business_id: BIZ,
    shop: "stavoz-test.myshopify.com",
    shop_name: "Test",
    time_zone: "America/Toronto",
    access_token: "tok",
    refresh_token: "r",
    expires_at: later,
    location_id: "gid://shopify/Location/1",
    unmatched: [],
    pushed,
    matched: 1,
    last_order_at: null,
    last_push_at: null,
    connected_at: later,
  });
  const status = async (
    pushed: Record<string, number>,
    ordersWebhooks: number,
  ) => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });
        if (url.includes("/rest/v1/rpc/my_role"))
          return new Response(JSON.stringify("Owner"));
        if (url.includes("/graphql.json")) {
          if (String(body.query).includes("webhookSubscriptionCreate"))
            return new Response(
              JSON.stringify({
                data: {
                  webhookSubscriptionCreate: {
                    userErrors: ordersWebhooks
                      ? []
                      : [
                          {
                            message:
                              "This app is not approved to subscribe to webhook topics containing protected customer data.",
                          },
                        ],
                  },
                },
              }),
            );
          return new Response(
            JSON.stringify({
              data: {
                webhookSubscriptions: {
                  nodes: Array.from({ length: ordersWebhooks }, (_, i) => ({
                    id: `w${i}`,
                  })),
                },
              },
            }),
          );
        }
        if (url.includes("shopify_connections"))
          return new Response(
            method === "GET" ? JSON.stringify([connWith(pushed)]) : null,
            { status: 200 },
          );
        return new Response("unexpected " + url, { status: 500 });
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await handleShopify(
      new Request("https://stavoz.app/api/shopify/status", {
        method: "POST",
        headers: { Authorization: "Bearer user" },
        body: JSON.stringify({ businessId: BIZ }),
      }),
      env,
    );
    return { data: (await res.json()) as { ordersRefused: boolean }, calls };
  };
  beforeEach(() =>
    vi.useFakeTimers({ now: new Date(Date.UTC(2027, 4, 1)), toFake: ["Date"] }),
  );
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("says so when Shopify refuses the order webhooks, and remembers it", async () => {
    const { data, calls } = await status({ webhooks: 3 }, 0);
    expect(data.ordersRefused).toBe(true);
    expect(
      calls.find(
        (c) => c.url.includes("shopify_connections") && c.method === "PATCH",
      )!.body,
    ).toEqual({ pushed: { webhooks: 3, orders: 0 } });
  });

  it("asks again while refused, and clears the warning once Shopify allows it", async () => {
    const { data, calls } = await status({ webhooks: 3, orders: 0 }, 1);
    expect(data.ordersRefused).toBe(false);
    expect(
      calls.some((c) =>
        String((c.body as { query?: string } | undefined)?.query).includes(
          "webhookSubscriptionCreate",
        ),
      ),
    ).toBe(true);
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({
      pushed: { webhooks: 3, orders: 1 },
    });
  });

  it("doesn't ask Shopify again once orders are coming in", async () => {
    const { data, calls } = await status({ webhooks: 3, orders: 1 }, 1);
    expect(data.ordersRefused).toBe(false);
    expect(calls.some((c) => c.url.includes("/graphql.json") && /webhook/i.test(String((c.body as { query?: string })?.query)))).toBe(false);
  });
});

describe("what the store has approved", () => {
  it("lists the access Stavoz asks for that the store hasn't granted", async () => {
    const { missingScopes, SCOPES } = await import("./shopify");
    expect(missingScopes([...SCOPES])).toEqual([]);
    expect(missingScopes(SCOPES.filter((s) => s !== "write_fulfillments"))).toEqual(["write_fulfillments"]);
    // Shopify lists a write scope without its read
    expect(missingScopes(SCOPES.filter((s) => s !== "read_inventory"))).toEqual([]);
  });

  it("doesn't record Delivered twice when Shopify sends back the one Stavoz just gave it", () => {
    expect(withDeliveryUpdate({ deliveredAt: "2027-05-01T10:00", events: [] }, { order_id: 1, status: "delivered", happened_at: "2027-05-01T15:00:00Z" }, "America/Toronto")).toBeNull();
  });
});

describe("discounts and refunds from Shopify", () => {
  it("takes discounts off each line's price, and keeps what the customer paid", () => {
    const discounted: ShopifyOrder = {
      ...order,
      total_price: "38.31",
      line_items: [
        { id: 1, title: "Croissant", sku: "", quantity: 4, price: "3.75", discount_allocations: [{ amount: "1.50" }] },
        { id: 2, title: "Cinnamon roll", sku: "", quantity: 2, price: "4.00", discount_allocations: [] },
      ],
      shipping_lines: [{ title: "Standard", price: "10.00", discount_allocations: [{ amount: "10.00" }] }],
    };
    const { sale } = salesOrderFrom(discounted, products, "America/Toronto");
    expect(sale.lines[0]).toEqual({ productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.375, listPrice: 3.75, uid: "1" });
    expect(sale.lines[1]).toEqual({ productId: "BKD-0006", name: "Cinnamon roll", qty: 2, price: 4, uid: "2" });
    expect(sale).toMatchObject({ customerPaid: 38.31, shipping: { kind: "ship", name: "Standard" } });
    expect(sale.shipping).not.toHaveProperty("charged"); // free shipping code
  });

  const base = () => ({
    status: "toPack",
    number: "#1042",
    customer: "Priya Raman",
    externalId: "5814793224359",
    payment: { method: "Card", paid: true },
    lines: [
      { productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75, uid: "11" },
      { productId: "BKD-0006", name: "Cinnamon roll", qty: 2, price: 4, uid: "12" },
    ],
    events: [] as { at: string; what: string; who?: string }[],
  });
  const refund = (items: { line_item_id: number; quantity: number; restock_type?: string }[], amount = "7.50") => ({ id: 900, order_id: 5814793224359, refund_line_items: items, transactions: [{ amount, kind: "refund", status: "success" }] });

  it("takes refunded items off an order that hasn't shipped, so it holds less stock", () => {
    const r = refundChanges(base(), refund([{ line_item_id: 11, quantity: 2, restock_type: "cancel" }]), products, "2026-12-09T18:00")!;
    expect(r.sale.lines[0]).toMatchObject({ qty: 2, refunded: 2 });
    expect(r.sale.status).toBe("toPack");
    expect(r.movements).toEqual([]);
    expect(r.sale.payment).toEqual({ method: "Card", paid: true, refunded: 7.5 });
    expect(r.sale.events.at(-1)).toEqual({ at: "2026-12-09T18:00", what: "Refunded $7.50 · 2 items", who: "Shopify" });
  });

  it("cancels an unshipped order when everything is refunded", () => {
    const r = refundChanges(base(), refund([{ line_item_id: 11, quantity: 4 }, { line_item_id: 12, quantity: 2 }], "23.00"), products, "2026-12-09T18:00")!;
    expect(r.sale.status).toBe("cancelled");
    expect(r.sale.events.at(-1)!.what).toBe("Refunded $23.00 · 6 items · order cancelled");
  });

  it("puts restocked items back after it shipped, but not ones already returned in Stavoz, and records it once", () => {
    const shipped = { ...base(), status: "shipped", lines: [{ ...base().lines[0], returned: 1 }, base().lines[1]] };
    const r = refundChanges(shipped, refund([{ line_item_id: 11, quantity: 4, restock_type: "return" }, { line_item_id: 12, quantity: 1, restock_type: "no_restock" }], "19.00"), products, "2026-12-09T18:00")!;
    expect(r.movements.map((m) => [m.id, m.kind, m.qty, m.reason])).toEqual([["shopify-refund-900-BKD-0009", "in", 3, "Customer return"]]);
    expect(r.sale.lines[0]).toMatchObject({ qty: 4, returned: 4, refunded: 4 });
    expect(r.sale.lines[1]).toMatchObject({ qty: 2, refunded: 1 });
    expect(r.restocked).toBe(3);
    expect(r.sale.events.at(-1)!.what).toBe("Refunded $19.00 · 5 items · 3 back in stock");
    expect(refundChanges(r.sale, refund([{ line_item_id: 11, quantity: 1 }]), products, "2026-12-09T18:05")).toBeNull();
  });

  it("matches older orders' lines by name, and records a money-only refund", () => {
    const old = { ...base(), lines: base().lines.map(({ uid: _uid, ...l }) => l) };
    const r = refundChanges(old, { id: 901, order_id: 1, refund_line_items: [{ line_item_id: 77, quantity: 1, line_item: { title: "Croissant" } }], transactions: [{ amount: "3.75" }] }, products, "2026-12-09T18:00")!;
    expect(r.sale.lines[0].qty).toBe(3);
    const money = refundChanges(base(), { id: 902, order_id: 1, refund_line_items: [], transactions: [{ amount: "5.00", kind: "refund", status: "success" }] }, products, "2026-12-09T18:00")!;
    expect(money.sale.events.at(-1)!.what).toBe("Refunded $5.00");
    expect(money.sale.lines).toEqual(base().lines);
  });
});

describe("returns customers ask for in Shopify", () => {
  const lines = [
    { productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75, uid: "11" },
    { productId: "BKD-0006", name: "Cinnamon roll", qty: 2, price: 4 },
  ];
  const node = (status: string, extra: Partial<ShopifyReturnNode> = {}): ShopifyReturnNode => ({
    id: "gid://shopify/Return/5",
    status,
    returnLineItems: {
      nodes: [
        { quantity: 2, customerNote: "Stale", returnReasonNote: "Stale", returnReasonDefinition: { name: "Damaged" }, fulfillmentLineItem: { lineItem: { id: "gid://shopify/LineItem/11", title: "Croissant" } } },
        { quantity: 1, fulfillmentLineItem: { lineItem: { id: "gid://shopify/LineItem/99", title: "Cinnamon roll" } } }, // an older line, matched by name
        { quantity: 1, fulfillmentLineItem: { lineItem: { id: "gid://shopify/LineItem/98", title: "Gift card" } } },
        { quantity: 0, fulfillmentLineItem: { lineItem: { id: "gid://shopify/LineItem/11", title: "Croissant" } } },
      ],
    },
    ...extra,
  });

  it("matches each item to the order's lines and keeps the reason and the customer's words once", () => {
    expect(returnFrom(node("REQUESTED"), lines, "2026-12-11T19:00")).toEqual({
      id: "gid://shopify/Return/5",
      status: "requested",
      at: "2026-12-11T19:00",
      lines: [
        { uid: "11", productId: "BKD-0009", name: "Croissant", qty: 2, reason: "Damaged", note: "Stale" },
        { uid: "99", productId: "BKD-0006", name: "Cinnamon roll", qty: 1 },
        { uid: "98", productId: "", name: "Gift card", qty: 1 },
      ],
    });
    expect(returnFrom(node("DECLINED", { decline: { note: " Opened food " } }), lines, "x")).toMatchObject({ status: "declined", declineNote: "Opened food" });
    expect(returnFrom(node("OPEN"), lines, "x")!.status).toBe("approved");
    expect(returnFrom(node("SOMETHING_NEW"), lines, "x")).toBeNull();
  });

  it("adds the return to the order once, follows its status, and keeps the shop's check", () => {
    const asked = returnFrom(node("REQUESTED"), lines, "2026-12-11T19:00")!;
    const sale: { lines: typeof lines; events: { at: string; what: string; who?: string }[]; returns?: ReturnRecord[] } = { lines, events: [] };
    const one = withReturn(sale, asked, "2026-12-11T19:01")!;
    expect(one.returns).toHaveLength(1);
    expect(one.events.at(-1)).toEqual({ at: "2026-12-11T19:01", what: "Return requested · 4 items · Damaged", who: "Shopify" });
    expect(withReturn(one, asked, "2026-12-11T19:02")).toBeNull(); // Shopify repeats webhooks
    const approved = withReturn(one, { ...asked, status: "approved", at: "later" }, "2026-12-11T19:05")!;
    expect(approved.returns).toEqual([{ ...asked, status: "approved" }]);
    expect(approved.events.at(-1)!.what).toBe("Return approved");
    const checked = { ...approved, returns: [{ ...approved.returns![0], checked: "restocked" as const }] };
    expect(withReturn(checked, { ...asked, status: "closed" }, "2026-12-12T09:00")!.returns![0]).toMatchObject({ status: "closed", checked: "restocked" });
  });

  it("leaves items on a return for the shop to check, instead of putting them back with the refund", () => {
    const sale = {
      status: "shipped",
      number: "#1042",
      customer: "Priya",
      externalId: "1",
      lines: [
        { productId: "BKD-0009", name: "Croissant", qty: 4, price: 3.75, uid: "11" },
        { productId: "BKD-0006", name: "Cinnamon roll", qty: 2, price: 4, uid: "12" },
      ] as SaleLine[],
      returns: [{ id: "r", status: "approved" as const, at: "x", lines: [{ uid: "11", productId: "BKD-0009", name: "Croissant", qty: 2 }] }],
    };
    const r = refundChanges(sale, { id: 5, order_id: 1, refund_line_items: [{ line_item_id: 11, quantity: 2, restock_type: "return" }, { line_item_id: 12, quantity: 1, restock_type: "return" }] }, products, "2026-12-12T10:00")!;
    expect(r.movements.map((m) => [m.productId, m.qty])).toEqual([["BKD-0006", 1]]);
    expect(r.sale.lines[0]).toMatchObject({ refunded: 2 });
    expect(r.sale.lines[0].returned).toBeUndefined();
  });
});
