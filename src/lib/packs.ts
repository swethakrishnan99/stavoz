// Suppliers often sell in cases or boxes while a shop counts single units: a product can say it
// "comes in a case of 24". Orders can then be placed in cases and deliveries counted in cases,
// while stock is always kept in single units.
import type { Pack } from "../types";

/** The product's pack, if it has a real one (more than one unit in it) */
export const packOf = (p?: { pack?: Pack } | null): Pack | undefined => (p?.pack && p.pack.size > 1 && Number.isInteger(p.pack.size) ? p.pack : undefined);

/** "case" → "cases", "box" → "boxes", "tray" → "trays", "battery" → "batteries" */
export function plural(name: string, n: number): string {
  if (n === 1) return name;
  if (/(s|x|z|ch|sh)$/i.test(name)) return `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

/** "3 cases" */
export const packCount = (n: number, pack: Pack) => `${n} ${plural(pack.name, n)}`;

/** "3 cases of 24" */
export const packsOf = (n: number, pack: Pack) => `${packCount(n, pack)} of ${pack.size}`;

/**
 * How many units, said in packs too: "3 cases", "3 cases + 5" (both in the pack's unit count shown elsewhere).
 * Empty when there's no pack or less than one pack.
 */
export function inPacks(units: number, pack?: Pack): string {
  if (!pack || units < pack.size) return "";
  const whole = Math.floor(units / pack.size);
  const rest = Math.round((units - whole * pack.size) * 1000) / 1000;
  return rest ? `${packCount(whole, pack)} + ${rest}` : packCount(whole, pack);
}

/** Reads the pack fields of a form: no size means no pack; a size needs to be a whole number of 2 or more */
export function readPack(size: string, name: string): { pack?: Pack; error?: string } {
  if (!size.trim()) return {};
  const n = Number(size);
  if (!Number.isInteger(n) || n < 2) return { error: "Enter how many are in one, 2 or more." };
  return { pack: { name: name.trim().toLowerCase() || "case", size: n } };
}

/** An order's quantity as the supplier sells it: "3 cases of 24 (72 pcs)", or "72 pcs" when not ordered in packs */
export function orderQty(o: { qty: number; unit: string; pack?: Pack }): string {
  const pack = packOf(o);
  if (!pack || o.qty % pack.size !== 0) return `${o.qty} ${o.unit}`;
  return `${packsOf(o.qty / pack.size, pack)} (${o.qty} ${o.unit})`;
}

/** Rounds an amount up to whole packs (unchanged without a pack) */
export const wholePacks = (units: number, pack?: Pack) => (pack && units > 0 ? Math.ceil(units / pack.size) * pack.size : units);
