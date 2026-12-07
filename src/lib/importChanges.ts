// What an import would change in each existing product, field by field ("Price: $12.00 → $14.00"),
// so nothing is overwritten without being seen first.
import type { CustomField, ImportRow, Product } from "../types";
import { money } from "./sampleData";
import { displayValue, fieldValue } from "./customFields";

export interface Change {
  label: string;
  from: string;
  to: string;
}

const blank = "(empty)";
const text = (v: string | undefined) => (v ?? "").trim() || blank;

/** The differences between a product as it is and as the file would leave it */
export function changesOf(before: Product, after: Product, fields: CustomField[] = []): Change[] {
  const out: Change[] = [];
  const add = (label: string, from: string, to: string) => {
    if (from !== to) out.push({ label, from, to });
  };
  add("Name", text(before.name), text(after.name));
  add("Category", text(before.cat), text(after.cat));
  add("Location", text(before.loc), text(after.loc));
  add("On hand", `${before.qty} ${before.unit}`, `${after.qty} ${before.unit}`);
  add("Unit", text(before.unit), text(after.unit));
  add("Reorder at", String(before.reorder), String(after.reorder));
  add("Unit cost", money(before.unitCost), money(after.unitCost));
  add("Price", before.price === undefined ? blank : money(before.price), after.price === undefined ? blank : money(after.price));
  add("Supplier", text(before.supplier), text(after.supplier));
  add("Barcode", text(before.barcode), text(after.barcode));
  for (const f of fields) {
    const a = fieldValue(before, f);
    const b = fieldValue(after, f);
    add(f.name, a ? displayValue(f, a) : blank, b ? displayValue(f, b) : blank);
  }
  return out;
}

export interface Plan {
  added: ImportRow[];
  /** Existing products the file changes, with what changes */
  changed: { row: ImportRow; before: Product; changes: Change[] }[];
  /** Existing products the file leaves exactly as they are */
  same: number;
}

/** Splits the file's rows into new products, changed products and ones already up to date */
export function planImport(rows: ImportRow[], products: Product[], fields: CustomField[] = []): Plan {
  const byId = new Map(products.map((p) => [p.id, p]));
  const plan: Plan = { added: [], changed: [], same: 0 };
  for (const row of rows) {
    const before = row.isNew ? undefined : byId.get(row.product.id);
    if (!before) {
      plan.added.push(row);
      continue;
    }
    const changes = changesOf(before, row.product, fields);
    if (changes.length) plan.changed.push({ row, before, changes });
    else plan.same++;
  }
  return plan;
}
