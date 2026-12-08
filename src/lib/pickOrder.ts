// Packing an order: where each item is kept, and the lines in walking order, so the packer passes each
// tank, shelf or box once. Locations go in the order the business lists them (Locations screen); lines
// for products without a known location (or not in Stavoz) go last, as they were.
import type { Product, SalesLine } from "../types";

export interface PickLine {
  line: SalesLine;
  index: number; // position in the order, for keys
  location?: string;
}

export function pickOrder(lines: SalesLine[], products: Product[], locationNames: string[]): PickLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const rank = new Map(locationNames.map((name, i) => [name, i]));
  const picks = lines.map((line, index) => ({ line, index, location: (line.productId && byId.get(line.productId)?.loc) || undefined }));
  const key = (p: PickLine) => (p.location === undefined ? Infinity : (rank.get(p.location) ?? locationNames.length));
  return picks.sort((a, b) => key(a) - key(b) || (a.location ?? "").localeCompare(b.location ?? "") || a.index - b.index);
}
