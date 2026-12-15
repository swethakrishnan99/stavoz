// Talks to Stavoz's own server (worker/shipping.ts) about shipping labels. The EasyPost key stays there.
import type { Address, Box } from "../types";

export interface ShippingStatus {
  connected: boolean;
  mode?: "test" | "live"; // test keys make free sample labels
  connectedAt?: string;
}

export interface Rate {
  id: string;
  carrier: string;
  service: string;
  price: number;
  currency: string;
  days?: number;
  arrives?: string; // YYYY-MM-DD
}

export interface BoughtLabel {
  shipment: string;
  carrier: string;
  service: string;
  tracking: string;
  cost: number;
  currency: string;
  url: string;
  trackingUrl?: string;
}

async function call<T>(action: "status" | "connect" | "disconnect" | "rates" | "buy" | "void", body: Record<string, unknown>, token: string): Promise<T> {
  const res = await fetch(`/api/shipping/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // No server here (for example the app running on a computer during development)
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) {
    if (action === "status") return { connected: false, unavailable: true } as T;
    throw new Error("Shipping labels aren't available here.");
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Try again.");
  return data;
}

export const shippingStatus = (businessId: string, token: string) => call<ShippingStatus & { unavailable?: boolean }>("status", { businessId }, token);
export const connectEasyPost = (businessId: string, apiKey: string, token: string) => call<ShippingStatus>("connect", { businessId, apiKey }, token);
export const disconnectEasyPost = (businessId: string, token: string) => call<ShippingStatus>("disconnect", { businessId }, token);
export const labelRates = (businessId: string, shipment: { from: Address; to: Address; parcel: Pick<Box, "length" | "width" | "height"> & { weight: number }; reference?: string; returning?: boolean }, token: string) =>
  call<{ shipment: string; rates: Rate[]; mode: "test" | "live" }>("rates", { businessId, ...shipment }, token);
export const buyLabel = (businessId: string, shipment: string, rate: string, token: string) => call<{ label: BoughtLabel; mode: "test" | "live" }>("buy", { businessId, shipment, rate }, token);
export const voidLabel = (businessId: string, shipment: string, token: string) => call<{ ok: true; status: string }>("void", { businessId, shipment }, token);

/** The label picture as a data URL, through Stavoz's server (EasyPost's files can't be read by the page directly) */
export async function labelPicture(url: string): Promise<string> {
  const res = await fetch(`/api/shipping/label?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error("The label couldn't be loaded. Try again.");
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The label couldn't be loaded. Try again."));
    reader.readAsDataURL(blob);
  });
}

/** Boxes to start with, in centimetres */
export const STARTER_BOXES: Box[] = [
  { name: "Small box", length: 20, width: 15, height: 10 },
  { name: "Medium box", length: 30, width: 25, height: 15 },
  { name: "Padded envelope", length: 30, width: 22, height: 3 },
];

/** "Ships Thu, Dec 10 · 2 business days", from what the carrier said */
export function arrival(r: Pick<Rate, "days" | "arrives">): string {
  const day = r.arrives ? new Date(`${r.arrives}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "";
  const days = r.days != null ? (r.days <= 1 ? "next day" : `${r.days} business days`) : "";
  return [day && `Arrives ${day}`, days].filter(Boolean).join(" · ");
}

/** What an address still needs before a carrier will take it */
export function addressGaps(a?: Partial<Address>): string[] {
  const names = { name: "name", street1: "street", city: "city", state: "province", zip: "postal code" } as const;
  return (Object.keys(names) as (keyof typeof names)[]).filter((k) => !a?.[k]?.trim()).map((k) => names[k]);
}

/** Best guess at an address in parts from one line ("88 Queen St E, Toronto ON M5C 1S6"), for orders from before parts were kept */
export function guessAddress(line: string, name: string): Address {
  const parts = line.split(/,\s*|\n/).map((p) => p.trim()).filter(Boolean);
  const last = parts.at(-1) ?? "";
  const m = last.match(/^(.*?)\s+([A-Z]{2})\s+([A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{5}(?:-\d{4})?)$/i);
  if (m && parts.length >= 2) {
    return { name, street1: parts[0], ...(parts.length > 2 && { street2: parts.slice(1, -1).join(", ") }), city: m[1], state: m[2].toUpperCase(), zip: m[3].toUpperCase(), country: /^\d/.test(m[3]) ? "US" : "CA" };
  }
  return { name, street1: parts[0] ?? "", city: "", state: "", zip: "", country: "CA" };
}

/** The cheapest rate, and the fastest when it's a different one */
export function rateTags(rates: Rate[]): Record<string, string> {
  if (!rates.length) return {};
  const tags: Record<string, string> = { [rates[0].id]: "Cheapest" };
  const timed = rates.filter((r) => r.days != null);
  const fastest = [...timed].sort((a, b) => a.days! - b.days! || a.price - b.price)[0];
  if (fastest && fastest.id !== rates[0].id && fastest.days! < (rates[0].days ?? Infinity)) tags[fastest.id] = "Fastest";
  return tags;
}

/** Against what the customer paid for shipping: "$2.32 left over" or "$1.20 more than they paid" */
export function shippingDifference(charged: number, cost: number): string {
  const d = Math.round((charged - cost) * 100) / 100;
  if (d === 0) return "same as they paid";
  return d > 0 ? `$${d.toFixed(2)} left over` : `$${(-d).toFixed(2)} more than they paid`;
}
