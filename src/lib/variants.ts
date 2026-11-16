// Variants: the same product in different sizes, colours or flavours. Each variant is a product of
// its own (own SKU, barcode and stock), linked to its siblings by `groupId`, with its `option`
// ("Small", "Red") at the end of its name: "Classic tee, Small".

import type { Product } from "../types";
import { nextSku } from "./productCsv";

/** The product's siblings, the product included, in the order they were added */
export const variantsOf = <P extends Product>(products: P[], p: Product): P[] =>
  p.groupId ? products.filter((x) => x.groupId === p.groupId) : [];

/** The group's name, without the option: "Classic tee" */
export function groupName(p: Product) {
  if (p.option && p.name.endsWith(`, ${p.option}`)) return p.name.slice(0, -(p.option.length + 2));
  return p.name;
}

/** Splits "Small, Medium; Large" into clean, unique options */
export function parseOptions(s: string) {
  const seen = new Set<string>();
  return s
    .split(/[,;\n]/)
    .map((o) => o.trim())
    .filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()));
}

/**
 * What adding variants to `base` changes: the base itself (if it isn't a variant yet, it becomes one,
 * named with `baseOption`) and the new products, which copy its details with no stock.
 */
export function planVariants(base: Product, all: Product[], options: string[], baseOption?: string) {
  const name = groupName(base);
  const groupId = base.groupId ?? base.id;
  const baseChanges: Partial<Product> | null = base.groupId ? null : { groupId, option: baseOption, name: baseOption ? `${name}, ${baseOption}` : name };
  const taken = new Set(variantsOf(all, base).map((v) => (v.option ?? "").toLowerCase()).concat((baseOption ?? base.option ?? "").toLowerCase()));
  const created: Product[] = [];
  for (const option of options) {
    if (taken.has(option.toLowerCase())) continue;
    taken.add(option.toLowerCase());
    const id = nextSku([...all, ...created], base.cat);
    created.push({ ...base, id, name: `${name}, ${option}`, option, groupId, qty: 0, barcode: undefined, recipe: undefined, fields: base.fields && { ...base.fields } });
  }
  return { baseChanges, created };
}

/** Puts each product's variants right after the first one of them, keeping the order otherwise */
export function keepVariantsTogether<P extends Product>(list: P[]): P[] {
  const out: P[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    if (!p.groupId) out.push(p);
    else if (!seen.has(p.groupId)) {
      seen.add(p.groupId);
      out.push(...list.filter((x) => x.groupId === p.groupId));
    }
  }
  return out;
}
