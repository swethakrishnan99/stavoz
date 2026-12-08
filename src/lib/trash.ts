// Products → Recently deleted: deleted products stay 30 days, then go for good.
import type { DeletedProduct, Product } from "../types";
import { nextSku } from "./productCsv";

export const KEEP_DELETED_DAYS = 30;
const DAY = 86_400_000;

/** Days before a deleted product goes for good (0 on its last day) */
export const daysLeft = (d: DeletedProduct, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(d.deletedAt) + KEEP_DELETED_DAYS * DAY - now) / DAY));

/** The deleted products still within 30 days */
export const stillKept = (trash: DeletedProduct[], now = Date.now()) => trash.filter((d) => Date.parse(d.deletedAt) + KEEP_DELETED_DAYS * DAY > now);

/**
 * The product as it comes back. If its SKU was given to another product meanwhile, it gets the next free
 * SKU in its category; if its Shopify item now follows another product, it comes back without that link.
 */
export function restored(d: DeletedProduct, products: Product[]): { product: Product; newSku?: string } {
  const p = d.product;
  const taken = products.some((x) => x.id.toLowerCase() === p.id.toLowerCase());
  const id = taken ? nextSku(products, p.cat) : p.id;
  const linkTaken = !!p.shopify && products.some((x) => x.shopify?.variant === p.shopify!.variant);
  const { shopify, ...rest } = p;
  const product: Product = { ...rest, id, ...(shopify && !linkTaken && { shopify }) };
  // Variants point at their group by the first product's SKU; a new SKU on its own starts no group
  if (taken && product.groupId === p.id) product.groupId = id;
  return taken ? { product, newSku: id } : { product };
}
