// Importing a Shopify store's products into Stavoz in one go (Settings → Shopify → Import products).
// Products Stavoz already has (same SKU or barcode) are only linked, keeping Stavoz's stock;
// the rest are added with Shopify's stock. Either way each one remembers its Shopify variant,
// so orders and stock follow it even if a SKU changes later. Products without a photo get the Shopify
// product's picture (see pictures, fetched on import).
import { nextSku } from "./productCsv";
import { tintFor } from "./templates";
import type { ImportRow, Product } from "../types";

/** One Shopify variant, as /api/shopify/products sends it (see ShopifyItem in worker/shopify.ts) */
export interface ShopifyItem {
  variant: string;
  item: string;
  product: string;
  productId: string;
  option?: string;
  sku?: string;
  barcode?: string;
  type?: string;
  price?: number;
  cost?: number;
  onHand: number;
  tracked: boolean;
  image?: string; // a small picture on Shopify's image server
}

export interface ShopifyImportPlan {
  rows: ImportRow[]; // ready for importProducts
  added: Product[];
  linked: { product: Product; by: "SKU" | "barcode" }[];
  already: number; // already linked to Stavoz products
  untracked: string[]; // Shopify doesn't count stock for these, so they're left out
  pictures: Record<string, string>; // Stavoz product id → its Shopify picture, for products without a photo
  pictureOnly: Product[]; // already linked, but without a photo: they get their Shopify picture
}

export const SHOPIFY_CATEGORY = "Shopify products";
const digits = (s?: string) => (s ?? "").replace(/\D/g, "");
const nameOf = (i: ShopifyItem) => (i.option ? `${i.product}, ${i.option}` : i.product);

export function planShopifyImport(items: ShopifyItem[], products: Product[], categories: string[], locationNames: string[]): ShopifyImportPlan {
  const plan: ShopifyImportPlan = { rows: [], added: [], linked: [], already: 0, untracked: [], pictures: {}, pictureOnly: [] };
  const linkedVariants = new Set(products.flatMap((p) => (p.shopify ? [p.shopify.variant] : [])));
  const claimed = new Set<string>(); // Stavoz products linked in this import
  const working: Pick<Product, "id">[] = [...products];
  const taken = (id: string) => working.some((p) => p.id.toLowerCase() === id.toLowerCase());
  const loc = locationNames[0] ?? "Main";
  const groups = new Map<string, string>(); // Shopify product → groupId of its new variants
  const newPerProduct = new Map<string, number>();

  const free = (p: Product) => !p.shopify && !claimed.has(p.id);
  const toAdd: ShopifyItem[] = [];
  for (const i of items) {
    if (linkedVariants.has(i.variant)) {
      plan.already++;
      const mine = products.find((p) => p.shopify?.variant === i.variant);
      if (mine && !mine.photo && i.image && !plan.pictures[mine.id]) {
        plan.pictures[mine.id] = i.image;
        plan.pictureOnly.push(mine);
      }
      continue;
    }
    if (!i.tracked) {
      plan.untracked.push(nameOf(i));
      continue;
    }
    const bySku = i.sku && products.find((p) => free(p) && p.id.toLowerCase() === i.sku!.toLowerCase());
    const code = digits(i.barcode);
    const byBarcode = !bySku && code.length >= 6 && products.find((p) => free(p) && digits(p.barcode) === code);
    const match = bySku || byBarcode;
    if (match) {
      claimed.add(match.id);
      const product = { ...match, shopify: { variant: i.variant, item: i.item } };
      plan.linked.push({ product, by: bySku ? "SKU" : "barcode" });
      if (i.image && !match.photo) plan.pictures[match.id] = i.image;
      plan.rows.push({ line: plan.rows.length + 1, product, isNew: false, newLocation: false });
      continue;
    }
    toAdd.push(i);
    newPerProduct.set(i.productId, (newPerProduct.get(i.productId) ?? 0) + 1);
  }

  const allCategories = [...categories];
  for (const i of toAdd) {
    const cat = allCategories.find((c) => c.toLowerCase() === (i.type ?? SHOPIFY_CATEGORY).toLowerCase()) ?? i.type ?? SHOPIFY_CATEGORY;
    if (!allCategories.includes(cat)) allCategories.push(cat);
    const sku = i.sku?.toUpperCase();
    const id = sku && !taken(sku) ? sku : nextSku(working, cat);
    const name = nameOf(i);
    const product: Product = {
      id,
      name,
      initial: name[0].toUpperCase(),
      tint: tintFor(allCategories, cat),
      cat,
      loc,
      qty: i.onHand,
      unit: "pcs",
      reorder: 0,
      unitCost: i.cost ?? 0,
      ...(i.price !== undefined && { price: i.price }),
      ...(i.barcode && { barcode: i.barcode }),
      shopify: { variant: i.variant, item: i.item },
    };
    // Several new variants of one Shopify product become variants of one Stavoz product
    if (i.option && (newPerProduct.get(i.productId) ?? 0) > 1) {
      if (!groups.has(i.productId)) groups.set(i.productId, id);
      product.groupId = groups.get(i.productId);
      product.option = i.option;
    }
    if (i.image) plan.pictures[id] = i.image;
    working.push(product);
    plan.added.push(product);
    plan.rows.push({ line: plan.rows.length + 1, product, isNew: true, newLocation: !locationNames.length });
  }
  return plan;
}

/** How many products the new items make: sizes of one product count once ("24 new products (30 with their sizes)") */
export const productsAmong = (items: Product[]) => new Set(items.map((p) => p.groupId ?? p.id)).size;
