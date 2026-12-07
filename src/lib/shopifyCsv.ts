// Products → Export → For Shopify: a file Shopify's Products → Import reads as it is.
// SKUs and barcodes stay the same, so once the store is connected Stavoz finds each product by itself.
// Products arrive in Shopify as drafts, so nothing goes live until the owner has checked it.
import type { Product } from "../types";
import { groupName } from "./variants";

export const SHOPIFY_HEADER = [
  "Title", "URL handle", "Vendor", "Type", "Tags", "Published on online store", "Status",
  "Option1 name", "Option1 value", "SKU", "Barcode", "Price", "Cost per item", "Charge tax",
  "Inventory tracker", "Inventory quantity", "Continue selling when out of stock", "Requires shipping",
];

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "product";
const amount = (n?: number) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "");

/** One row per product; variants of one product share a handle, with their option in Option1 */
export function shopifyRows(products: Product[], vendor: string): string[][] {
  // Shopify needs a product's variants on rows next to each other
  const order = new Map<string, number>();
  products.forEach((p, i) => order.set(p.groupId ?? p.id, order.get(p.groupId ?? p.id) ?? i));
  products = [...products].sort((a, b) => order.get(a.groupId ?? a.id)! - order.get(b.groupId ?? b.id)!);
  const handles = new Map<string, string>(); // group or product → handle
  const used = new Set<string>();
  const handleFor = (key: string, title: string) => {
    let h = handles.get(key);
    if (h) return { handle: h, first: false };
    const base = slug(title);
    h = base;
    for (let n = 2; used.has(h); n++) h = `${base}-${n}`;
    used.add(h);
    handles.set(key, h);
    return { handle: h, first: true };
  };

  return products.map((p) => {
    const variant = !!p.groupId && !!p.option;
    const title = variant ? groupName(p) : p.name;
    const { handle, first } = handleFor(variant ? `group:${p.groupId}` : `product:${p.id}`, title);
    const tracked = !p.bundle; // a bundle's stock comes from its items, so Shopify doesn't count it
    return [
      first ? title : "",
      handle,
      first ? vendor : "",
      first ? p.cat : "",
      first ? p.cat : "",
      first ? "true" : "",
      first ? "draft" : "",
      variant && first ? "Option" : "",
      variant ? p.option! : "",
      p.id,
      p.barcode ?? "",
      amount(p.price),
      amount(p.unitCost),
      "true",
      tracked ? "shopify" : "",
      tracked ? String(Math.max(0, Math.floor(p.qty))) : "",
      "deny",
      "true",
    ];
  });
}
