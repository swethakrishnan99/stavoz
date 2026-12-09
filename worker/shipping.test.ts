// @vitest-environment node
import { carrierName, easyPostError, handleShipping, isLabelUrl, keyMode, missing, parcelFor, ratesFrom, serviceName } from "./shipping";
import type { Env } from "./shared";

const BIZ = "6d6a1bc3-afd8-4761-bc5a-54ed7ce46b89";
const env: Env = { ASSETS: { fetch: async () => new Response() }, SUPABASE_URL: "https://db.test", SUPABASE_PUBLISHABLE_KEY: "pub", SUPABASE_SERVICE_KEY: "service" } as Env;
const from = { name: "Green Water Aquatic", street1: "30 Meadowglen Pl", city: "Scarborough", state: "ON", zip: "M1G 0A6", country: "CA" };
const to = { name: "Swetha Krishnan", street1: "616-30 Meadowglen Place", city: "Toronto", state: "ON", zip: "m1g 0a6", country: "CA" };

describe("shipping label helpers", () => {
  it("tells test keys from production keys, and refuses anything else", () => {
    expect(keyMode("EZTK1234567890abcdef")).toBe("test");
    expect(keyMode("EZAK1234567890abcdef")).toBe("live");
    expect(keyMode("sk_live_123")).toBeNull();
    expect(keyMode("EZAK 123")).toBeNull();
  });

  it("says carriers and services in plain words", () => {
    expect(carrierName("CanadaPost")).toBe("Canada Post");
    expect(carrierName("SomeNewCarrier")).toBe("Some New Carrier");
    expect(serviceName("ExpeditedParcel")).toBe("Expedited Parcel");
    expect(serviceName("FEDEX_GROUND")).toBe("Fedex Ground");
    expect(serviceName("Priority")).toBe("Priority");
  });

  it("turns centimetres and kilograms into inches and ounces", () => {
    expect(parcelFor({ length: 20, width: 15, height: 10, weight: 0.6 })).toEqual({ length: 7.9, width: 5.9, height: 3.9, weight: 21.2 });
  });

  it("lists rates cheapest first, with days and dates when the carrier gives them", () => {
    expect(
      ratesFrom([
        { id: "rate_2", carrier: "UPS", service: "Standard", rate: "17.65", currency: "CAD", delivery_days: 3 },
        { id: "rate_1", carrier: "CanadaPost", service: "ExpeditedParcel", rate: "12.84", currency: "CAD", est_delivery_days: 2, delivery_date: "2026-12-10T00:00:00Z" },
        { id: "rate_3", carrier: "X", service: "Y", rate: "n/a", currency: "CAD" },
      ])
    ).toEqual([
      { id: "rate_1", carrier: "Canada Post", service: "Expedited Parcel", price: 12.84, currency: "CAD", days: 2, arrives: "2026-12-10" },
      { id: "rate_2", carrier: "UPS", service: "Standard", price: 17.65, currency: "CAD", days: 3 },
    ]);
  });

  it("explains EasyPost's errors, and what an address is missing", () => {
    expect(easyPostError({ error: { message: "Invalid API key" } }, 401)).toContain("didn't accept the API key");
    expect(easyPostError({ error: { message: "Wrong address.", errors: [{ field: "to_address.zip", message: "is invalid" }] } }, 422)).toBe("Wrong address. to_address.zip: is invalid");
    expect(missing({ ...to, street1: "", zip: " " })).toEqual(["street", "postal code"]);
  });

  it("only passes on EasyPost's own label files", () => {
    expect(isLabelUrl("https://easypost-files.s3.us-west-2.amazonaws.com/files/postage_label/20261209/abc.png")).toBe(true);
    expect(isLabelUrl("https://evil.example/a.png")).toBe(false);
    expect(isLabelUrl("http://easypost-files.s3.us-west-2.amazonaws.com/a.png")).toBe(false);
    expect(isLabelUrl("https://easypost-files.s3.amazonaws.com.evil.example/a.png")).toBe(false);
  });
});

describe("buying labels through EasyPost", () => {
  afterEach(() => vi.unstubAllGlobals());

  function servers(opts: { role?: string; connected?: boolean; easypost?: (path: string, body: unknown) => Response } = {}) {
    const calls: { url: string; method: string; body?: unknown; auth?: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body, auth: new Headers(init?.headers).get("Authorization") });
        if (url.includes("/rpc/my_role")) return new Response(JSON.stringify(opts.role ?? "Owner"));
        if (url.includes("/subscriptions")) return new Response("[]");
        if (url.includes("easypost_connections")) return new Response(method === "GET" ? JSON.stringify(opts.connected === false ? [] : [{ business_id: BIZ, api_key: "EZTKsecretsecret123", mode: "test" }]) : null, { status: 200 });
        if (url.startsWith("https://api.easypost.com/v2")) return opts.easypost?.(url.slice(27), body) ?? new Response("{}");
        return new Response("unexpected " + url, { status: 500 });
      })
    );
    return calls;
  }
  const post = (path: string, body: Record<string, unknown>) =>
    handleShipping(new Request(`https://stavoz.app/api/shipping/${path}`, { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify({ businessId: BIZ, ...body }) }), env);
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-09T12:00:00Z"), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("checks the key with EasyPost before keeping it, and never shows it back", async () => {
    const calls = servers({ easypost: () => new Response(JSON.stringify({ addresses: [] })) });
    const res = await post("connect", { apiKey: " EZTK1234567890abcdef " });
    expect(await res.json()).toEqual({ connected: true, mode: "test" });
    expect(calls.find((c) => c.url.includes("api.easypost.com"))!.auth).toBe(`Basic ${btoa("EZTK1234567890abcdef:")}`);
    expect(calls.find((c) => c.method === "POST" && c.url.includes("easypost_connections"))!.body).toMatchObject({ business_id: BIZ, api_key: "EZTK1234567890abcdef", mode: "test" });
    expect(await (await post("status", {})).json()).toEqual({ connected: true, mode: "test" });
  });

  it("turns down a key EasyPost refuses, and staff can't connect", async () => {
    servers({ easypost: () => new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 }) });
    const res = await post("connect", { apiKey: "EZAK1234567890abcdef" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("didn't accept the API key");
    servers({ role: "Staff" });
    expect((await post("connect", { apiKey: "EZAK1234567890abcdef" })).status).toBe(403);
  });

  it("gets rates for the box in inches and ounces, with 4×6 labels", async () => {
    const calls = servers({
      easypost: () => new Response(JSON.stringify({ id: "shp_1", rates: [{ id: "rate_1", carrier: "CanadaPost", service: "ExpeditedParcel", rate: "12.84", currency: "CAD", delivery_days: 2 }] })),
    });
    const res = await post("rates", { from, to, parcel: { length: 20, width: 15, height: 10, weight: 0.6 }, reference: "#1003" });
    expect(await res.json()).toEqual({ shipment: "shp_1", mode: "test", rates: [{ id: "rate_1", carrier: "Canada Post", service: "Expedited Parcel", price: 12.84, currency: "CAD", days: 2 }] });
    const sent = calls.find((c) => c.url.endsWith("/shipments"))!.body as { shipment: Record<string, unknown> };
    expect(sent.shipment).toMatchObject({ to_address: { zip: "M1G 0A6", country: "CA" }, parcel: { weight: 21.2 }, options: { label_format: "PNG", label_size: "4x6" }, reference: "#1003" });
  });

  it("says what an address is missing before asking EasyPost", async () => {
    const calls = servers();
    const res = await post("rates", { from: { ...from, street1: "" }, to, parcel: { length: 20, width: 15, height: 10, weight: 0.6 } });
    expect(((await res.json()) as { error: string }).error).toBe("Your ship-from address needs a street. Add it in Settings → Connected apps → Shipping labels.");
    expect(calls.some((c) => c.url.includes("api.easypost.com"))).toBe(false);
  });

  it("buys the label picked and gives back its tracking and picture", async () => {
    const calls = servers({
      easypost: () =>
        new Response(
          JSON.stringify({
            id: "shp_1",
            tracking_code: "7023441088921056",
            selected_rate: { id: "rate_1", carrier: "CanadaPost", service: "ExpeditedParcel", rate: "12.84", currency: "CAD" },
            postage_label: { label_url: "https://easypost-files.s3.us-west-2.amazonaws.com/files/postage_label/a.png" },
            tracker: { public_url: "https://track.easypost.com/abc" },
          })
        ),
    });
    expect(await (await post("buy", { shipment: "shp_1", rate: "rate_1" })).json()).toEqual({
      mode: "test",
      label: { shipment: "shp_1", carrier: "Canada Post", service: "Expedited Parcel", tracking: "7023441088921056", cost: 12.84, currency: "CAD", url: "https://easypost-files.s3.us-west-2.amazonaws.com/files/postage_label/a.png", trackingUrl: "https://track.easypost.com/abc" },
    });
    expect(calls.find((c) => c.url.includes("/shipments/shp_1/buy"))!.body).toEqual({ rate: { id: "rate_1" } });
  });

  it("needs EasyPost connected first", async () => {
    servers({ connected: false });
    const res = await post("rates", { from, to, parcel: { length: 20, width: 15, height: 10, weight: 0.6 } });
    expect(res.status).toBe(404);
  });

  it("asks EasyPost for a void's refund", async () => {
    const calls = servers({ easypost: () => new Response(JSON.stringify({ refund_status: "submitted" })) });
    expect(await (await post("void", { shipment: "shp_1" })).json()).toEqual({ ok: true, status: "submitted" });
    expect(calls.some((c) => c.url.endsWith("/shipments/shp_1/refund"))).toBe(true);
  });
});
