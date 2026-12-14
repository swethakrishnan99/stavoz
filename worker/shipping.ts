// Shipping labels through EasyPost: each business connects its own EasyPost account (its API key stays
// here, on the server), then Stavoz asks for rates from the carriers on that account, buys the label
// picked, and can void it. The label is paid by the business's EasyPost account, never through Stavoz.
import { isPro, NEEDS_PRO } from "./plan";
import { db, json, MANAGE, roleOf, type Env } from "./shared";

const API = "https://api.easypost.com/v2";

/** An address as EasyPost wants it */
export interface ShipAddress {
  name: string;
  company?: string;
  street1: string;
  street2?: string;
  city: string;
  state: string; // province, like ON
  zip: string;
  country: string; // CA, US
  phone?: string;
  email?: string;
}

/** A box, in centimetres and kilograms (Stavoz's units); EasyPost gets inches and ounces */
export interface Parcel {
  length: number;
  width: number;
  height: number;
  weight: number;
}

export interface Rate {
  id: string;
  carrier: string; // "Canada Post"
  service: string; // "Expedited Parcel"
  price: number;
  currency: string;
  days?: number; // business days in transit
  arrives?: string; // YYYY-MM-DD, when the carrier says
}

/** What a bought label gives back */
export interface Label {
  shipment: string; // EasyPost's shipment id, to void it later
  carrier: string;
  service: string;
  tracking: string;
  cost: number;
  currency: string;
  url: string; // the label picture (4×6)
  trackingUrl?: string;
}

interface Connection {
  business_id: string;
  api_key: string;
  mode: "test" | "live";
  connected_at: string;
}

/** EasyPost's carrier names in plain words ("CanadaPost" → "Canada Post") */
const CARRIER_NAMES: Record<string, string> = { CanadaPost: "Canada Post", DHLExpress: "DHL Express", FedEx: "FedEx", UPS: "UPS", USPS: "USPS", Purolator: "Purolator", Canpar: "Canpar", Loomis: "Loomis Express", LoomisExpress: "Loomis Express" };
export const carrierName = (c: string) => CARRIER_NAMES[c] ?? c.replace(/([a-z])([A-Z])/g, "$1 $2");
/** "ExpeditedParcel" → "Expedited Parcel", "FEDEX_GROUND" → "Fedex Ground" */
export const serviceName = (s: string) =>
  s.includes("_") ? s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");

/** A key's kind: test keys (EZTK…) make free sample labels, production keys (EZAK…) buy real ones */
export const keyMode = (key: string): "test" | "live" | null => (/^EZTK[\w]{10,}$/.test(key) ? "test" : /^EZAK[\w]{10,}$/.test(key) ? "live" : null);

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;
/** cm and kg → inches and ounces (EasyPost's units), never below what a carrier will take */
export const parcelFor = (p: Parcel) => ({ length: round(Math.max(0.1, p.length / 2.54)), width: round(Math.max(0.1, p.width / 2.54)), height: round(Math.max(0.1, p.height / 2.54)), weight: round(Math.max(0.1, p.weight * 35.274)) });

interface EasyPostRate {
  id: string;
  carrier: string;
  service: string;
  rate: string;
  currency: string;
  delivery_days?: number | null;
  est_delivery_days?: number | null;
  delivery_date?: string | null;
}

/** EasyPost's rates, cheapest first, in plain words */
export function ratesFrom(rates: EasyPostRate[]): Rate[] {
  return rates
    .map((r) => ({
      id: r.id,
      carrier: carrierName(r.carrier),
      service: serviceName(r.service),
      price: Number(r.rate),
      currency: r.currency,
      ...((r.delivery_days ?? r.est_delivery_days) != null && { days: (r.delivery_days ?? r.est_delivery_days)! }),
      ...(r.delivery_date && { arrives: r.delivery_date.slice(0, 10) }),
    }))
    .filter((r) => Number.isFinite(r.price))
    .sort((a, b) => a.price - b.price);
}

/** What EasyPost said went wrong, in a sentence */
export function easyPostError(body: unknown, status: number): string {
  const e = (body as { error?: { message?: string; errors?: { field?: string; message?: string }[] } } | null)?.error;
  if (status === 401 || e?.message?.match(/api key/i)) return "EasyPost didn't accept the API key. Check it in Settings → Connected apps → Shipping labels.";
  const detail = e?.errors?.map((x) => [x.field, x.message].filter(Boolean).join(": ")).join("; ");
  return [e?.message, detail].filter(Boolean).join(" ") || `EasyPost didn't answer (${status}). Try again.`;
}

async function easyPost<T>(key: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Basic ${btoa(`${key}:`)}`, "Content-Type": "application/json", Accept: "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => null)) as T;
  if (!res.ok) throw new ShippingError(easyPostError(data, res.status), res.status === 401 ? 400 : 422);
  return data;
}

class ShippingError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
  }
}

async function connectionOf(env: Env, businessId: string): Promise<Connection | null> {
  const res = await db(env, `easypost_connections?business_id=eq.${businessId}&select=*`);
  if (!res.ok) throw new Error(`database ${res.status}`);
  return ((await res.json()) as Connection[])[0] ?? null;
}

/** Checks the caller can use the business's labels, and returns its EasyPost connection */
async function usable(env: Env, request: Request, businessId: string) {
  if (!(await roleOf(env, request, businessId))) throw new ShippingError("Not allowed", 403);
  const c = await connectionOf(env, businessId);
  if (!c) throw new ShippingError("Connect EasyPost first, in Settings → Connected apps → Shipping labels.", 404);
  if (!(await isPro(env, businessId))) throw new ShippingError(NEEDS_PRO, 402);
  return c;
}

const clean = (a: ShipAddress): ShipAddress => ({
  name: a.name?.trim().slice(0, 100) ?? "",
  ...(a.company?.trim() && { company: a.company.trim().slice(0, 100) }),
  street1: a.street1?.trim().slice(0, 100) ?? "",
  ...(a.street2?.trim() && { street2: a.street2.trim().slice(0, 100) }),
  city: a.city?.trim().slice(0, 60) ?? "",
  state: a.state?.trim().slice(0, 30) ?? "",
  zip: a.zip?.trim().toUpperCase().slice(0, 12) ?? "",
  country: (a.country?.trim() || "CA").toUpperCase().slice(0, 2),
  ...(a.phone?.trim() && { phone: a.phone.trim().slice(0, 30) }),
  ...(a.email?.trim() && { email: a.email.trim().slice(0, 100) }),
});

/** What's missing from an address before a carrier will take it */
export function missing(a: ShipAddress): string[] {
  return (["name", "street1", "city", "state", "zip"] as const).filter((k) => !a[k]?.trim()).map((k) => ({ name: "name", street1: "street", city: "city", state: "province", zip: "postal code" })[k]);
}

// ── Requests from the app ─────────────────────────────────────────────────────────────────────

/** POST /api/shipping/status { businessId } → whether EasyPost is connected, and with which kind of key */
async function status(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!(await roleOf(env, request, businessId))) return json({ error: "Not allowed" }, 403);
  const c = await connectionOf(env, businessId);
  return json(c ? { connected: true, mode: c.mode, connectedAt: c.connected_at } : { connected: false });
}

/** POST /api/shipping/connect { businessId, apiKey }: checks the key with EasyPost, then keeps it here */
async function connect(env: Env, request: Request) {
  const { businessId, apiKey } = (await request.json()) as { businessId: string; apiKey: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can connect EasyPost" }, 403);
  const key = String(apiKey ?? "").trim();
  const mode = keyMode(key);
  if (!mode) return json({ error: "That doesn't look like an EasyPost API key. It starts with EZAK (production) or EZTK (test)." }, 400);
  await easyPost(key, "GET", "/addresses?page_size=1"); // throws if EasyPost turns the key down
  const res = await db(env, "easypost_connections?on_conflict=business_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ business_id: businessId, api_key: key, mode, connected_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
  return json({ connected: true, mode });
}

/** POST /api/shipping/disconnect { businessId }: forgets the key */
async function disconnect(env: Env, request: Request) {
  const { businessId } = (await request.json()) as { businessId: string };
  if (!MANAGE.includes((await roleOf(env, request, businessId)) ?? "")) return json({ error: "Only owners and managers can disconnect EasyPost" }, 403);
  await db(env, `easypost_connections?business_id=eq.${businessId}`, { method: "DELETE" });
  return json({ connected: false });
}

/** POST /api/shipping/rates { businessId, from, to, parcel, reference } → a shipment and its rates */
async function rates(env: Env, request: Request) {
  const { businessId, from, to, parcel, reference, returning } = (await request.json()) as { businessId: string; from: ShipAddress; to: ShipAddress; parcel: Parcel; reference?: string; returning?: boolean };
  const c = await usable(env, request, businessId);
  const f = clean(from);
  const t = clean(to);
  // A return label goes the other way: from the customer back to the shop
  const [shop, customer] = returning ? [t, f] : [f, t];
  if (missing(shop).length) return json({ error: `Your ship-from address needs a ${missing(shop).join(", ")}. Add it in Settings → Connected apps → Shipping labels.` }, 400);
  if (missing(customer).length) return json({ error: `The customer's address needs a ${missing(customer).join(", ")}.` }, 400);
  if (![parcel?.length, parcel?.width, parcel?.height, parcel?.weight].every((n) => Number(n) > 0)) return json({ error: "Enter the box size and weight." }, 400);
  const shipment = await easyPost<{ id: string; rates: EasyPostRate[]; messages?: { carrier?: string; message?: string }[] }>(c.api_key, "POST", "/shipments", {
    shipment: { from_address: f, to_address: t, parcel: parcelFor(parcel), options: { label_format: "PNG", label_size: "4x6" }, ...(reference && { reference: String(reference).slice(0, 50) }) },
  });
  const list = ratesFrom(shipment.rates ?? []);
  if (!list.length) {
    const why = shipment.messages?.map((m) => [m.carrier && carrierName(m.carrier), m.message].filter(Boolean).join(": ")).join(" · ");
    return json({ error: `No carrier offered a rate for this box and address.${why ? ` ${why}` : ""}` }, 422);
  }
  return json({ shipment: shipment.id, rates: list, mode: c.mode });
}

/** POST /api/shipping/buy { businessId, shipment, rate } → the label */
async function buy(env: Env, request: Request) {
  const { businessId, shipment, rate } = (await request.json()) as { businessId: string; shipment: string; rate: string };
  const c = await usable(env, request, businessId);
  if (!/^shp_\w+$/.test(shipment) || !/^rate_\w+$/.test(rate)) return json({ error: "Pick a rate" }, 400);
  const bought = await easyPost<{
    id: string;
    tracking_code: string;
    selected_rate: EasyPostRate;
    postage_label: { label_url: string };
    tracker?: { public_url?: string };
  }>(c.api_key, "POST", `/shipments/${shipment}/buy`, { rate: { id: rate } });
  const label: Label = {
    shipment: bought.id,
    carrier: carrierName(bought.selected_rate.carrier),
    service: serviceName(bought.selected_rate.service),
    tracking: bought.tracking_code,
    cost: Number(bought.selected_rate.rate),
    currency: bought.selected_rate.currency,
    url: bought.postage_label.label_url,
    ...(bought.tracker?.public_url && { trackingUrl: bought.tracker.public_url }),
  };
  return json({ label, mode: c.mode });
}

/** POST /api/shipping/void { businessId, shipment }: asks for the label's money back (if it hasn't been used) */
async function voidLabel(env: Env, request: Request) {
  const { businessId, shipment } = (await request.json()) as { businessId: string; shipment: string };
  const c = await usable(env, request, businessId);
  if (!/^shp_\w+$/.test(shipment)) return json({ error: "Not a label" }, 400);
  const r = await easyPost<{ refund_status?: string }>(c.api_key, "POST", `/shipments/${shipment}/refund`);
  return json({ ok: true, status: r.refund_status ?? "submitted" });
}

/** Only EasyPost's label files */
export function isLabelUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (/^easypost-files[\w.-]*\.amazonaws\.com$/.test(u.hostname) || /(^|\.)easypost\.com$/.test(u.hostname) || /^[\w-]+\.easypostcdn\.com$/.test(u.hostname));
  } catch {
    return false;
  }
}

/** GET /api/shipping/label?url=: the label picture through Stavoz, so the app can print it with the packing slip */
async function labelImage(request: Request) {
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (!isLabelUrl(url)) return json({ error: "Only EasyPost labels" }, 400);
  const res = await fetch(url, { headers: { Accept: "image/*" } });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return json({ error: "Label not found" }, 404);
  const body = await res.arrayBuffer();
  if (body.byteLength > 5_000_000) return json({ error: "Label too big" }, 413);
  return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" } });
}

/** Everything under /api/shipping */
export async function handleShipping(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/shipping/label" && request.method === "GET") return await labelImage(request);
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    if (path === "/api/shipping/status") return await status(env, request);
    if (path === "/api/shipping/connect") return await connect(env, request);
    if (path === "/api/shipping/disconnect") return await disconnect(env, request);
    if (path === "/api/shipping/rates") return await rates(env, request);
    if (path === "/api/shipping/buy") return await buy(env, request);
    if (path === "/api/shipping/void") return await voidLabel(env, request);
    return json({ error: "Not found" }, 404);
  } catch (e) {
    if (e instanceof ShippingError) return json({ error: e.message }, e.status);
    console.error("shipping", e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
