// @vitest-environment node
import { handleSquare, localStamp, makeState, matchProduct, readState, saleMovements, verifySquareSignature, type Env, type StavozProduct } from "./square";

const KEY = "sig-key";
const URL_ = "https://stavoz.app/api/square/webhook";
async function sign(body: string, key = KEY, url = URL_) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(url + body)))));
}

const products: StavozProduct[] = [
  { id: "BKD-0009", name: "Croissant", unit: "pcs", loc: "Front counter", unitCost: 1.2 },
  { id: "BKD-0003", name: "Sourdough loaf", unit: "loaves", loc: "Front counter", unitCost: 3, barcode: "0 62000 41237 5" },
];

describe("Square signatures and state", () => {
  it("accepts Square's signature and refuses anything changed", async () => {
    const body = '{"type":"payment.updated"}';
    expect(await verifySquareSignature(body, await sign(body), KEY, URL_)).toBe(true);
    expect(await verifySquareSignature(body + " ", await sign(body), KEY, URL_)).toBe(false);
    expect(await verifySquareSignature(body, await sign(body, KEY, "https://evil.example/x"), KEY, URL_)).toBe(false);
    expect(await verifySquareSignature(body, null, KEY, URL_)).toBe(false);
  });

  it("only trusts its own state, and only for 15 minutes", async () => {
    const id = "6f1c2a8e-0000-4000-8000-000000000001";
    const state = await makeState(id, "secret", 0);
    expect(await readState(state, "secret", 60_000)).toBe(id);
    expect(await readState(state, "secret", 16 * 60_000)).toBeNull();
    expect(await readState(state, "other", 60_000)).toBeNull();
    expect(await readState(state.replace(/^./, "x"), "secret", 60_000)).toBeNull();
  });

  it("writes times the way the app does, in the shop's time zone", () => {
    expect(localStamp("2026-11-16T14:05:00Z", "America/Toronto")).toBe("2026-11-16T09:05");
    expect(localStamp("2026-07-01T03:30:00Z", "America/Vancouver")).toBe("2026-06-30T20:30");
  });
});

describe("matching Square items to products", () => {
  it("matches by SKU, barcode or name", () => {
    expect(matchProduct({ uid: "1", name: "Anything", sku: "bkd-0009", quantity: 1 }, products)?.id).toBe("BKD-0009");
    expect(matchProduct({ uid: "1", name: "Bread", sku: "062000412375", quantity: 1 }, products)?.id).toBe("BKD-0003");
    expect(matchProduct({ uid: "1", name: "croissant ", variation: "Regular", quantity: 1 }, products)?.id).toBe("BKD-0009");
    expect(matchProduct({ uid: "1", name: "Sourdough", variation: "loaf", quantity: 1 }, products)?.id).toBe("BKD-0003");
    expect(matchProduct({ uid: "1", name: "Latte", quantity: 1 }, products)).toBeNull();
  });

  it("turns an order into Sold movements and lists what didn't match", () => {
    const { movements, unmatched } = saleMovements(
      "ORD1",
      [
        { uid: "a", name: "Croissant", quantity: 3 },
        { uid: "b", name: "Latte", variation: "Large", quantity: 2 },
      ],
      products,
      "2026-11-16T09:05"
    );
    expect(movements).toEqual([
      { id: "sq-ORD1-a", kind: "out", qty: 3, unit: "pcs", productId: "BKD-0009", product: "Croissant", reason: "Sold", note: "Square sale", loc: "Front counter", who: "Square", at: "2026-11-16T09:05", unitCost: 1.2 },
    ]);
    expect(unmatched).toEqual([{ name: "Latte, Large" }]);
  });

  it("sells a bundle by taking each of its items out", () => {
    const box: StavozProduct = { id: "BKD-0099", name: "Pastry box", unit: "boxes", loc: "Front counter", unitCost: 0, bundle: [{ productId: "BKD-0009", qty: 3 }, { productId: "BKD-0003", qty: 1 }] };
    const { movements } = saleMovements("ORD2", [{ uid: "x", name: "Pastry box", quantity: 2 }], [...products, box], "2026-11-16T09:05");
    expect(movements.map((m) => [m.id, m.productId, m.qty])).toEqual([
      ["sq-ORD2-x-BKD-0009", "BKD-0009", 6],
      ["sq-ORD2-x-BKD-0003", "BKD-0003", 2],
    ]);
  });
});

describe("the Square webhook", () => {
  const env: Env = {
    ASSETS: { fetch: async () => new Response("app") },
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "pub",
    SUPABASE_SERVICE_KEY: "service",
    SQUARE_APP_ID: "app",
    SQUARE_APP_SECRET: "secret",
    SQUARE_WEBHOOK_KEY: KEY,
  };
  const far = new Date(Date.now() + 20 * 86_400_000).toISOString();
  const conn = { business_id: "biz-1", merchant_id: "M1", merchant_name: "Maple", access_token: "tok", refresh_token: "r", expires_at: far, locations: { L1: "America/Toronto" }, unmatched: [], last_sale_at: null, connected_at: far };

  function fakeServers(inserted: unknown[], insertStatus = 201) {
    return vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://db.test/rest/v1/subscriptions")) return new Response(JSON.stringify([{ business_id: "biz-1", source: "manual", status: "active" }]));
      if (url.startsWith("https://db.test/rest/v1/square_connections")) return new Response(init?.method === "PATCH" ? null : JSON.stringify([conn]), { status: 200 });
      if (url.startsWith("https://db.test/rest/v1/records?")) return new Response(JSON.stringify(products.map(({ id, ...data }) => ({ id, data }))));
      if (url === "https://db.test/rest/v1/records") {
        inserted.push(...JSON.parse(String(init!.body)));
        return new Response(null, { status: insertStatus });
      }
      if (url.endsWith("/v2/orders/ORD1"))
        return new Response(JSON.stringify({ order: { id: "ORD1", location_id: "L1", line_items: [{ uid: "a", name: "Croissant", quantity: "4", catalog_object_id: "V1" }] } }));
      if (url.endsWith("/v2/catalog/batch-retrieve")) return new Response(JSON.stringify({ objects: [{ id: "V1", item_variation_data: { sku: "BKD-0009" } }] }));
      return new Response("unexpected " + url, { status: 500 });
    });
  }
  afterEach(() => vi.unstubAllGlobals());

  const event = JSON.stringify({ type: "payment.updated", merchant_id: "M1", data: { object: { payment: { status: "COMPLETED", order_id: "ORD1", created_at: "2026-11-16T14:05:00Z" } } } });
  const post = async (body: string, signature?: string) =>
    handleSquare(new Request(URL_, { method: "POST", body, headers: { "x-square-hmacsha256-signature": signature ?? (await sign(body)) } }), env);

  it("records a completed sale as a Sold movement for the business", async () => {
    const inserted: { business_id: string; collection: string; id: string; data: { qty: number; productId: string; at: string } }[] = [];
    vi.stubGlobal("fetch", fakeServers(inserted));
    const res = await post(event);
    expect(await res.json()).toEqual({ ok: true, recorded: 1, unmatched: 0 });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ business_id: "biz-1", collection: "movements", id: "sq-ORD1-a", data: { qty: 4, productId: "BKD-0009", at: "2026-11-16T09:05" } });
  });

  it("does nothing twice when Square repeats a notification", async () => {
    vi.stubGlobal("fetch", fakeServers([], 409));
    expect(await (await post(event)).json()).toEqual({ ok: true, duplicate: true });
  });

  it("refuses a notification that isn't signed by Square", async () => {
    const fetch = fakeServers([]);
    vi.stubGlobal("fetch", fetch);
    expect((await post(event, "bad")).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores payments that aren't complete", async () => {
    const fetch = fakeServers([]);
    vi.stubGlobal("fetch", fetch);
    const pending = event.replace("COMPLETED", "APPROVED");
    expect(await (await post(pending)).json()).toEqual({ ok: true });
    expect(fetch).not.toHaveBeenCalled();
  });
});
