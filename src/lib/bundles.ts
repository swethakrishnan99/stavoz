// Bundles: products sold as a set (a gift box of three items). A bundle has no stock of its own:
// it's available as many times as its items allow, and selling one takes each item out.

import type { Product, RecipeLine } from "../types";

/** How many whole bundles the items on hand make */
export function bundleAvailable(lines: RecipeLine[], products: Pick<Product, "id" | "qty">[]) {
  if (!lines.length) return 0;
  return Math.min(
    ...lines.map((l) => {
      const p = products.find((x) => x.id === l.productId);
      return p && l.qty > 0 ? Math.floor(p.qty / l.qty + 1e-9) : 0;
    })
  );
}

/** Profit on one item sold at its price, as a share of the price (null without a price) */
export function margin(price: number | undefined, cost: number) {
  if (!price || price <= 0) return null;
  return (price - cost) / price;
}

/** What one bundle costs: the items' costs added up */
export const bundleCost = (lines: RecipeLine[], products: Pick<Product, "id" | "unitCost">[]) =>
  lines.reduce((sum, l) => sum + l.qty * (products.find((p) => p.id === l.productId)?.unitCost ?? 0), 0);
