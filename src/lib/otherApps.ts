// Product files exported from QuickBooks Online, read as Stavoz's own product spreadsheet: Products → Import
// turns them into Stavoz's columns first (see productCsv.ts), then checks them like any other file.
// Shopify files are recognised only to point people to the Shopify connection (Settings → Shopify →
// Import products), which brings in stock as well; Shopify's own product files often leave it out.

export type FileSource = "stavoz" | "shopify" | "quickbooks";

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which app made the file, from its header row */
export function sourceOf(header: string[]): FileSource {
  const cols = new Set(header.map(norm));
  if (cols.has("productservicename") || cols.has("quantityonhand") || cols.has("salespricerate") || cols.has("incomeaccount")) return "quickbooks";
  if (cols.has("title") && (cols.has("urlhandle") || cols.has("handle") || cols.has("variantsku") || cols.has("inventoryquantity") || cols.has("variantinventoryqty"))) return "shopify";
  return "stavoz";
}

export const SOURCE_NAMES: Record<FileSource, string> = { stavoz: "Stavoz", shopify: "Shopify", quickbooks: "QuickBooks" };

/** Stavoz's columns, in the order the converted file has them */
const OUT = ["SKU", "Name", "Category", "Location", "On hand", "Unit", "Reorder at", "Unit cost", "Price", "Supplier", "Barcode"] as const;
type Out = Record<(typeof OUT)[number], string>;

export interface Converted {
  table: string[][];
  source: FileSource;
  /** Rows left out on purpose, like QuickBooks services, which have no stock */
  skipped: number;
}

/** "Fish & Shrimp:Live Shrimp" → "Live Shrimp": Stavoz categories are one level, so a sub-category keeps its own name */
const lastPart = (s: string) => s.split(":").map((p) => p.trim()).filter(Boolean).pop() ?? "";
const money = (s: string) => s.replace(/[^0-9.-]/g, "");
const wholeOrBlank = (s: string) => {
  const n = Number(money(s));
  return s.trim() === "" || !Number.isFinite(n) ? "" : String(Math.max(0, Math.round(n)));
};

/** What a Shopify product file gets instead of an import */
export const SHOPIFY_FILE =
  "This is a Shopify export. Connect your store in Settings → Connected apps → Shopify and choose Import products there: it brings in stock too, which Shopify's files often leave out.";

/**
 * Turns a QuickBooks product export into Stavoz's product spreadsheet.
 * New products get `location` and "pcs" (QuickBooks has neither), and "Uncategorized" when the file has no category.
 * For a product already in Stavoz (its SKU is in `known`), a blank quantity leaves its stock as it is.
 * A Stavoz file comes back unchanged; a Shopify file throws SHOPIFY_FILE.
 */
export function fromOtherApps(table: string[][], location: string, known: ReadonlySet<string> = new Set()): Converted {
  if (table.length === 0) return { table, source: "stavoz", skipped: 0 };
  const header = table[0];
  const source = sourceOf(header);
  if (source === "stavoz") return { table, source, skipped: 0 };
  if (source === "shopify") throw new Error(SHOPIFY_FILE);

  const at = (...names: string[]) => {
    for (const n of names) {
      const i = header.findIndex((h) => norm(h) === norm(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const cell = (cells: string[], i: number) => (i >= 0 ? String(cells[i] ?? "").trim() : "");
  const rows: Out[] = [];
  let skipped = 0;
  const blank = (): Out => ({ SKU: "", Name: "", Category: "", Location: location, "On hand": "0", Unit: "pcs", "Reorder at": "", "Unit cost": "", Price: "", Supplier: "", Barcode: "" });

  {
    // QuickBooks Online: Sales → Products and services → Export. Services have no stock, so they're left out.
    const c = {
      name: at("Product/Service Name", "Product/Service", "Name"),
      type: at("Type", "Item type"),
      sku: at("SKU"),
      category: at("Category", "Product/Service category"),
      qty: at("Quantity On Hand", "Qty On Hand"),
      reorder: at("Reorder Point"),
      price: at("Sales Price / Rate", "Sales Price/Rate", "Price/Rate", "Sales price"),
      cost: at("Purchase Cost", "Cost"),
      vendor: at("Preferred Vendor"),
    };
    for (const cells of table.slice(1)) {
      if (cells.every((v) => !String(v ?? "").trim())) continue;
      const name = lastPart(cell(cells, c.name));
      const type = cell(cells, c.type).toLowerCase();
      if (!name || type.startsWith("service") || type.startsWith("bundle") || type.startsWith("group") || type.startsWith("category")) {
        skipped++;
        continue;
      }
      rows.push({
        ...blank(),
        SKU: cell(cells, c.sku),
        Name: name,
        Category: lastPart(cell(cells, c.category)) || "Uncategorized",
        "On hand": wholeOrBlank(cell(cells, c.qty)) || (known.has(cell(cells, c.sku).toUpperCase()) ? "" : "0"),
        "Reorder at": wholeOrBlank(cell(cells, c.reorder)),
        "Unit cost": money(cell(cells, c.cost)),
        Price: money(cell(cells, c.price)),
        Supplier: cell(cells, c.vendor),
      });
    }
  }

  return { table: [[...OUT], ...rows.map((r) => OUT.map((k) => r[k]))], source, skipped };
}
