// @vitest-environment node
import { handleEmbedded, linkCode, shopifyPage } from "./embedded";
import { roleOf, verifyShopifyIdToken, type Env } from "./shared";
import { redactShop } from "./shopify";

const SECRET = "shh-secret";
const env = { SUPABASE_URL: "https://db.example", SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SERVICE_KEY: "k", SHOPIFY_CLIENT_ID: "client-1", SHOPIFY_CLIENT_SECRET: SECRET } as Env;
const SHOP = "maple-bakery.myshopify.com";
const BIZ = "00000000-0000-4000-8000-0000000000b1";

const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bytesUrl = (b: ArrayBuffer) => b64url(String.fromCharCode(...new Uint8Array(b)));
async function idToken(claims: Record<string, unknown> = {}, secret = SECRET) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: "client-1", sub: "42", exp: now + 60, nbf: now - 1, iat: now, ...claims }));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = bytesUrl(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${header}.${payload}`)));
  return `${header}.${payload}.${sig}`;
}

describe("Shopify admin ID tokens", () => {
  it("accepts the admin's token for this app and store, and nothing else", async () => {
    expect(await verifyShopifyIdToken(await idToken(), env)).toEqual({ shop: SHOP, userId: "42" });
    expect(await verifyShopifyIdToken(await idToken({}, "other-secret"), env)).toBeNull();
    expect(await verifyShopifyIdToken(await idToken({ aud: "another-app" }), env)).toBeNull();
    expect(await verifyShopifyIdToken(await idToken({ exp: Math.floor(Date.now() / 1000) - 60 }), env)).toBeNull();
    expect(await verifyShopifyIdToken(await idToken({ dest: "https://evil.example" }), env)).toBeNull();
    expect(await verifyShopifyIdToken(await idToken({ iss: "https://other.myshopify.com/admin" }), env)).toBeNull();
    expect(await verifyShopifyIdToken("not.a.token", env)).toBeNull();
  });

  it("makes codes that are easy to type", () => {
    expect(linkCode(new Uint8Array([0, 1, 2, 30, 31, 62, 255, 8]))).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe("Stavoz inside the Shopify admin", () => {
  let calls: { url: string; method: string; body?: unknown }[] = [];
  let connected: string | null = BIZ;
  beforeEach(() => {
    calls = [];
    connected = BIZ;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.url;
        const method = init?.method ?? "GET";
        const body = init?.body ? (typeof init.body === "string" ? (init.body.startsWith("{") || init.body.startsWith("[") ? JSON.parse(init.body) : init.body) : String(init.body)) : undefined;
        calls.push({ url, method, body });
        const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        if (url.includes("/shopify_connections?shop=eq.")) return reply(connected ? [{ business_id: connected }] : []);
        if (url.includes("/businesses?id=eq.") && method === "GET") return reply([{ id: BIZ, name: "Maple Bakery" }]);
        if (url.includes("/records?") && method === "GET") return reply([{ collection: "products", id: "P1", data: { qty: 3 }, deleted: false, updated_at: "2026-11-18T10:00:00Z" }]);
        if (url.includes("/records?on_conflict")) return new Response(null, { status: 201 });
        if (url.includes("/members?")) return reply([{ user_id: "u1", name: "Ana", email: "ana@example.com", role: "Manager" }]);
        return reply([]);
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const post = async (action: string, body: unknown = {}, token?: string) =>
    handleEmbedded(new Request(`https://stavoz.app/api/embedded/${action}`, { method: "POST", headers: { Authorization: `Bearer ${token ?? (await idToken())}` }, body: JSON.stringify(body) }), env);

  it("opens the store's business", async () => {
    const res = await post("session");
    expect(await res.json()).toEqual({ business: { id: BIZ, name: "Maple Bakery", role: "Owner" }, shop: SHOP, userId: "42" });
  });

  it("refuses without a good token, or for another business", async () => {
    expect((await post("pull", { businessId: BIZ }, "bad")).status).toBe(401);
    expect((await post("pull", { businessId: "00000000-0000-4000-8000-0000000000ff" })).status).toBe(403);
  });

  it("reads and saves the store's records", async () => {
    const pulled = await (await post("pull", { businessId: BIZ, since: "2026-11-18T09:00:00Z" })).json();
    expect(pulled).toEqual({ records: [{ collection: "products", id: "P1", data: { qty: 3 }, deleted: false, updated_at: "2026-11-18T10:00:00Z" }], latest: "2026-11-18T10:00:00Z" });
    expect(calls.find((c) => c.url.includes("/records?"))!.url).toContain(`business_id=eq.${BIZ}&updated_at=gt.2026-11-18T09%3A00%3A00Z`);

    expect((await post("push", { businessId: BIZ, records: [{ collection: "products", id: "P1", data: { qty: 4 } }] })).status).toBe(200);
    expect(calls.find((c) => c.url.includes("on_conflict"))!.body).toEqual([{ business_id: BIZ, collection: "products", id: "P1", data: { qty: 4 }, deleted: false }]);
    expect((await post("push", { businessId: BIZ, records: [{ collection: "secrets", id: "x" }] })).status).toBe(400);
  });

  it("lets people be invited to use Stavoz outside Shopify, but not as owners", async () => {
    expect((await post("invite", { businessId: BIZ, email: "Sam@Example.com", name: "Sam", role: "Staff" })).status).toBe(200);
    expect(calls.find((c) => c.url.includes("/invites?on_conflict"))!.body).toEqual({ business_id: BIZ, email: "sam@example.com", name: "Sam", role: "Staff" });
    expect((await post("invite", { businessId: BIZ, email: "x@example.com", role: "Owner" })).status).toBe(400);
  });

  it("gives a link code to move the store to another business", async () => {
    const res = await post("linkCode");
    const { code } = (await res.json()) as { code: string };
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({ link_code: code });
  });

  it("lets Stavoz's other endpoints know the person inside Shopify runs the store", async () => {
    const req = new Request("https://stavoz.app/api/quickbooks/status", { headers: { Authorization: `Bearer ${await idToken()}` } });
    expect(await roleOf(env, req, BIZ)).toBe("Owner");
    connected = null;
    expect(await roleOf(env, req, BIZ)).toBeNull();
  });

  it("serves the page only inside this store's admin, with the app's client ID", async () => {
    const assets = { fetch: async () => new Response('<meta name="shopify-api-key" content="STAVOZ_SHOPIFY_CLIENT_ID" />', { headers: { "Content-Type": "text/html", "X-Frame-Options": "DENY" } }) };
    const res = await shopifyPage(new Request(`https://stavoz.app/shopify?shop=${SHOP}&host=abc`), { ...env, ASSETS: assets });
    expect(res.headers.get("Content-Security-Policy")).toBe(`frame-ancestors https://${SHOP} https://admin.shopify.com;`);
    expect(res.headers.get("X-Frame-Options")).toBeNull();
    expect(await res.text()).toBe('<meta name="shopify-api-key" content="client-1" />');
    const other = await shopifyPage(new Request("https://stavoz.app/shopify/products?shop=evil.example"), { ...env, ASSETS: assets });
    expect(other.headers.get("Content-Security-Policy")).toBe("frame-ancestors https://admin.shopify.com https://*.myshopify.com;");
  });

  it("first time from Shopify: gets the store's access token, makes its business and connects it", async () => {
    const made = "00000000-0000-4000-8000-0000000000c9";
    let conn: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.url;
        const method = init?.method ?? "GET";
        calls.push({ url, method, body: init?.body });
        const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        if (url === `https://${SHOP}/admin/oauth/access_token`) return reply({ access_token: "shpat_new", refresh_token: "r1", expires_in: 3600 });
        if (url.includes("/graphql.json")) {
          const q = JSON.parse(String(init!.body)).query as string;
          if (q.includes("locations")) return reply({ data: { shop: { name: "Maple Bakery", ianaTimezone: "America/Toronto" }, locations: { nodes: [{ id: "gid://shopify/Location/1", isActive: true, fulfillsOnlineOrders: true }] } } });
          return reply({ data: { webhookSubscriptionCreate: { userErrors: [] }, productVariants: { nodes: [], pageInfo: { hasNextPage: false } } } });
        }
        if (url.includes("/shopify_connections?shop=eq.")) return reply(conn ? [{ business_id: made }] : []);
        if (url.includes("/businesses?shopify_shop=eq.")) return reply([]);
        if (url.endsWith("/rest/v1/businesses") && method === "POST") return reply([{ id: made }], 201);
        if (url.includes("/shopify_connections?on_conflict")) return ((conn = JSON.parse(String(init!.body))), new Response(null, { status: 201 }));
        if (url.includes("/shopify_connections?business_id=eq.") && method === "GET") return reply(conn ? [conn] : []);
        if (url.includes("/businesses?id=eq.") && method === "GET") return reply([{ id: made, name: "Maple Bakery" }]);
        return reply([]);
      }),
    );
    const res = await post("session");
    expect(await res.json()).toEqual({ business: { id: made, name: "Maple Bakery", role: "Owner" }, shop: SHOP, userId: "42" });
    const exchange = calls.find((c) => c.url.endsWith("/admin/oauth/access_token"))!;
    expect(new URLSearchParams(String(exchange.body)).get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:token-exchange");
    expect(new URLSearchParams(String(exchange.body)).get("requested_token_type")).toBe("urn:shopify:params:oauth:token-type:offline-access-token");
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith("/rest/v1/businesses"))!.body))).toEqual({ name: "maple-bakery", shopify_shop: SHOP });
    expect(conn).toMatchObject({ business_id: made, shop: SHOP, access_token: "shpat_new", location_id: "gid://shopify/Location/1" });
    expect(calls.some((c) => c.url.includes(`/businesses?id=eq.${made}&name=eq.maple-bakery`) && c.method === "PATCH")).toBe(true);
  });

  it("erases a store's data when Shopify asks: all of it for a store-only business, customers otherwise", async () => {
    const run = async (createdBy: string | null, members: unknown[]) => {
      const seen: { url: string; method: string; body?: string }[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          seen.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
          const reply = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
          if (url.includes("/businesses?shopify_shop=eq.")) return reply([{ id: BIZ, created_by: createdBy }]);
          if (url.includes("/members?")) return reply(members);
          if (url.includes("/records?") && !init?.method) return reply([{ id: "shopify-9", data: { customer: "Ana Lima", address: "1 Main St", number: "#1001" } }]);
          return new Response(null, { status: 204 });
        }),
      );
      await redactShop(env, SHOP);
      return seen;
    };
    const storeOnly = await run(null, []);
    expect(storeOnly.map((c) => `${c.method} ${c.url.replace("https://db.example/rest/v1/", "")}`)).toContain(`DELETE businesses?id=eq.${BIZ}`);

    const shared = await run("00000000-0000-0000-0000-00000000000a", [{ user_id: "u" }]);
    expect(shared.some((c) => c.method === "DELETE" && c.url.includes("businesses?id="))).toBe(false);
    expect(JSON.parse(shared.find((c) => c.method === "PATCH" && c.url.includes("records?"))!.body!)).toEqual({ data: { customer: "Removed at the store's request", number: "#1001" } });
    expect(shared.some((c) => c.method === "PATCH" && c.body === JSON.stringify({ shopify_shop: null }))).toBe(true);
  });
});
