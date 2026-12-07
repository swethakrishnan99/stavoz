// Product files exported from Shopify or QuickBooks Online, read as Stavoz's own product spreadsheet.
// People bring whatever their old tool exported, so Products → Import turns those files into
// Stavoz's columns first (see productCsv.ts), then checks them like any other file.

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

/**
 * Turns a Shopify or QuickBooks product export into Stavoz's product spreadsheet.
 * New products get `location` and "pcs" (neither app has them), and "Uncategorized" when the file has no category.
 * A Stavoz file comes back unchanged.
 */
export function fromOtherApps(table: string[][], location: string): Converted {
  if (table.length === 0) return { table, source: "stavoz", skipped: 0 };
  const header = table[0];
  const source = sourceOf(header);
  if (source === "stavoz") return { table, source, skipped: 0 };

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

  if (source === "shopify") {
    // Shopify writes one row per variant; only a product's first row has its title. Old exports
    // also add rows with only an image on them, which aren't products.
    const c = {
      handle: at("URL handle", "Handle"),
      title: at("Title"),
      type: at("Type"),
      category: at("Product category"),
      vendor: at("Vendor"),
      sku: at("SKU", "Variant SKU"),
      barcode: at("Barcodes", "Barcode", "Variant Barcode"),
      qty: at("Inventory quantity", "Variant Inventory Qty"),
      price: at("Price", "Variant Price"),
      cost: at("Cost per item"),
      options: [at("Option1 value"), at("Option2 value"), at("Option3 value")],
    };
    const parents = new Map<string, { title: string; type: string; vendor: string }>();
    for (const cells of table.slice(1)) {
      if (cells.every((v) => !String(v ?? "").trim())) continue;
      const handle = cell(cells, c.handle);
      const title = cell(cells, c.title);
      if (title) parents.set(handle, { title, type: cell(cells, c.type) || lastPart(cell(cells, c.category).replace(/>/g, ":")), vendor: cell(cells, c.vendor) });
      const parent = parents.get(handle);
      const options = c.options.map((i) => cell(cells, i)).filter((o) => o && o !== "Default Title");
      const isVariant = cell(cells, c.sku) || cell(cells, c.price) || cell(cells, c.qty) || options.length;
      if (!parent || !isVariant) {
        skipped += parent ? 0 : 1; // image rows are quietly left out; a row with no product at all is counted
        continue;
      }
      rows.push({
        ...blank(),
        SKU: cell(cells, c.sku),
        Name: options.length ? `${parent.title}, ${options.join(" / ")}` : parent.title,
        Category: parent.type || "Uncategorized",
        "On hand": wholeOrBlank(cell(cells, c.qty)) || "0",
        "Unit cost": money(cell(cells, c.cost)),
        Price: money(cell(cells, c.price)),
        Supplier: parent.vendor,
        Barcode: cell(cells, c.barcode).replace(/^'/, ""),
      });
    }
  } else {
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
        "On hand": wholeOrBlank(cell(cells, c.qty)) || "0",
        "Reorder at": wholeOrBlank(cell(cells, c.reorder)),
        "Unit cost": money(cell(cells, c.cost)),
        Price: money(cell(cells, c.price)),
        Supplier: cell(cells, c.vendor),
      });
    }
  }

  return { table: [[...OUT], ...rows.map((r) => OUT.map((k) => r[k]))], source, skipped };
}
