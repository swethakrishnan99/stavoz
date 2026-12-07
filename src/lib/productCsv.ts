// The product spreadsheet format: Products → Export writes it and Products → Import CSV reads it,
// so an exported file can be edited and imported again.
// Custom fields get a column each, after the standard ones, headed with the field's name.
import { skuPrefix, tintFor } from "./templates";
import { checkValue, cleanValue, fieldValue } from "./customFields";
import type { CustomField, ImportError, ImportRow, Product } from "../types";

export const PRODUCT_CSV_HEADER = ["SKU", "Name", "Category", "Location", "On hand", "Unit", "Reorder at", "Unit cost", "Price", "Supplier", "Barcode"];

/** The header for a business's products, with a column per custom field */
export const productHeader = (fields: CustomField[] = []) => [...PRODUCT_CSV_HEADER, ...fields.map((f) => f.name)];

export const productToRow = (p: Product, fields: CustomField[] = []): (string | number)[] => [
  p.id, p.name, p.cat, p.loc, p.qty, p.unit, p.reorder, p.unitCost, p.price ?? "", p.supplier ?? "", p.barcode ?? "",
  ...fields.map((f) => fieldValue(p, f)),
];


/** Next free SKU for a category, e.g. ING-0045 */
export function nextSku(products: Pick<Product, "id">[], cat: string): string {
  const prefix = skuPrefix(cat);
  const used = products.filter((p) => p.id.startsWith(`${prefix}-`)).map((p) => Number(p.id.slice(4)) || 0);
  return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(4, "0")}`;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z]/g, "");
type Column = "sku" | "name" | "cat" | "loc" | "qty" | "unit" | "reorder" | "cost" | "price" | "supplier" | "barcode";
const COLUMN_KEYS: Record<string, Column> = { sku: "sku", name: "name", product: "name", category: "cat", location: "loc", onhand: "qty", quantity: "qty", qty: "qty", unit: "unit", reorderat: "reorder", reorderpoint: "reorder", unitcost: "cost", cost: "cost", price: "price", sellingprice: "price", salesprice: "price", supplier: "supplier", barcode: "barcode" };

const REQUIRED = ["name", "cat", "loc", "qty", "unit"] as const;
const COLUMN_NAMES: Record<Column, string> = { sku: "SKU", name: "Name", cat: "Category", loc: "Location", qty: "On hand", unit: "Unit", reorder: "Reorder at", cost: "Unit cost", price: "Price", supplier: "Supplier", barcode: "Barcode" };

/**
 * Checks spreadsheet rows against the current products.
 * Returns { rows: [{ line, product, isNew, newLocation }], errors: [{ line, message }] }.
 * Rows with the SKU of an existing product update it; other rows add a product.
 * A file with a SKU column can have just the columns to change (say SKU and Unit cost): an update only
 * touches the columns in the file, and an empty cell keeps what's there. New products need
 * Name, Category, Location, On hand and Unit.
 */
export function readProductRows(
  table: string[][],
  products: Product[],
  locationNames: string[],
  categories: string[],
  fields: CustomField[] = []
): { rows: ImportRow[]; errors: ImportError[] } {
  if (table.length === 0) return { rows: [], errors: [{ line: 1, message: "The file is empty." }] };
  // A column named like a custom field fills that field; standard columns win if the names clash
  const fieldCols = table[0].map((h) => (COLUMN_KEYS[norm(h)] ? undefined : fields.find((f) => f.name.trim().toLowerCase() === h.trim().toLowerCase())));
  const keys = table[0].map((h) => COLUMN_KEYS[norm(h)]);
  const has = (k: Column) => keys.includes(k);
  const missing = REQUIRED.filter((k) => !has(k));
  if (!has("sku") && missing.length) {
    return { rows: [], errors: [{ line: 1, message: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.map((k) => COLUMN_NAMES[k]).join(", ")}. To update only some details, include a SKU column.` }] };
  }
  if (!keys.some((k) => k && k !== "sku") && !fieldCols.some(Boolean)) {
    return { rows: [], errors: [{ line: 1, message: "There's nothing to update: add a column such as Unit cost or Reorder at next to the SKU." }] };
  }

  const rows: ImportRow[] = [];
  const errors: ImportError[] = [];
  const seen = new Set<string>();
  const known = new Map(products.map((p) => [p.id, p]));
  const working = [...products]; // so generated SKUs in this file don't clash with each other

  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const get = (k: Column) => (has(k) ? (cells[keys.indexOf(k)] ?? "").trim() : "");
    if (cells.every((c) => !String(c ?? "").trim())) return; // blank line
    const problems: string[] = [];
    let sku = get("sku").toUpperCase();
    const existing = sku ? known.get(sku) : undefined;

    // A product not in Stavoz yet needs the columns a new product needs
    if (!existing && missing.length) {
      errors.push({ line, message: `${sku ? `SKU ${sku} isn't in your products` : "No SKU"}. To add it as a new product, the file needs ${missing.map((k) => COLUMN_NAMES[k]).join(", ")} columns.` });
      return;
    }

    const name = get("name");
    // A category the business doesn't have yet is added when the file is imported
    const catText = get("cat");
    const cat = categories.find((c) => c.toLowerCase() === catText.toLowerCase()) ?? catText;
    const loc = get("loc");
    const qtyText = get("qty");
    const reorderText = get("reorder");
    const costText = get("cost").replace(/[$,]/g, "");
    const priceText = get("price").replace(/[$,]/g, "");
    const price = Number(priceText);
    const unit = get("unit");
    const qty = Number(qtyText);
    const reorder = Number(reorderText);
    const cost = Number(costText);

    if (!existing) {
      if (!name) problems.push("name is missing");
      if (!cat) problems.push("category is missing");
      if (!loc) problems.push("location is missing");
      if (!unit) problems.push("unit is missing");
      if (qtyText === "") problems.push("on hand must be a whole number, 0 or more");
    }
    if (qtyText !== "" && (!Number.isInteger(qty) || qty < 0)) problems.push("on hand must be a whole number, 0 or more");
    if (reorderText !== "" && (!Number.isInteger(reorder) || reorder < 0)) problems.push("reorder at must be a whole number, 0 or more");
    if (costText !== "" && (!Number.isFinite(cost) || cost < 0)) problems.push("unit cost must be a number, 0 or more");
    if (priceText !== "" && (!Number.isFinite(price) || price < 0)) problems.push("price must be a number, 0 or more");

    const values: Record<string, string> = {};
    fieldCols.forEach((f, col) => {
      if (!f) return;
      const raw = (cells[col] ?? "").trim();
      const problem = checkValue(f, raw);
      if (problem) problems.push(problem.charAt(0).toLowerCase() + problem.slice(1, -1));
      else if (raw) values[f.id] = cleanValue(f, raw);
    });

    if (sku && seen.has(sku)) problems.push(`SKU ${sku} appears twice in the file`);
    const label = name || existing?.name || (sku ? `SKU ${sku}` : "Row");
    if (problems.length) {
      errors.push({ line, message: `${label}: ${problems.join("; ")}.` });
      return;
    }
    if (!sku) sku = nextSku(working, cat);
    seen.add(sku);

    // Filled cells change the product; empty cells and columns not in the file keep what it has
    const base: Product = existing ?? { id: sku, name, initial: name[0].toUpperCase(), tint: tintFor(categories, cat), cat, loc, qty: 0, unit, reorder: 0, unitCost: 0, supplier: "", barcode: "" };
    const locName = loc ? (locationNames.find((l) => l.toLowerCase() === loc.toLowerCase()) ?? loc) : base.loc;
    const product: Product = {
      ...base,
      id: sku,
      name: name || base.name,
      cat: cat || base.cat,
      loc: locName,
      qty: qtyText !== "" ? qty : base.qty,
      unit: unit || base.unit,
      reorder: reorderText !== "" ? reorder : base.reorder,
      unitCost: costText !== "" ? cost : base.unitCost,
      ...(priceText !== "" && { price }),
      supplier: get("supplier") || base.supplier || "",
      barcode: get("barcode") || base.barcode || "",
    };
    // Fields with a column in the file take its value (an empty cell clears it); others are kept
    const fieldValues = { ...existing?.fields };
    fieldCols.forEach((f) => {
      if (!f) return;
      if (values[f.id]) fieldValues[f.id] = values[f.id];
      else delete fieldValues[f.id];
    });
    if (Object.keys(fieldValues).length) product.fields = fieldValues;
    else delete product.fields;
    working.push(product);
    rows.push({
      line,
      product,
      isNew: !existing,
      newLocation: !!loc && !locationNames.some((l) => l.toLowerCase() === loc.toLowerCase()),
    });
  });
  return { rows, errors };
}
