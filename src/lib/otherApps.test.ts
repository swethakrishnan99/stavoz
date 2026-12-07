import { fromOtherApps, sourceOf } from "./otherApps";
import { readProductRows } from "./productCsv";
import { shopifyRows, SHOPIFY_HEADER } from "./shopifyCsv";
import type { Product } from "../types";

const CATS = ["Guppies", "Shrimps", "Food"];

// The columns of a current Shopify export (Products → Export), trimmed to the ones that matter here
const SHOPIFY = [
  ["Title", "URL handle", "Description", "Vendor", "Product category", "Type", "Tags", "Published on online store", "Status", "SKU", "Barcode", "Option1 name", "Option1 value", "Price", "Cost per item", "Inventory tracker", "Inventory quantity", "Product image URL"],
  ["Red Cherry Shrimp", "red-cherry-shrimp", "<p>Hardy</p>", "Green Water Aquatic", "Animals & Pet Supplies > Live Animals", "Shrimps", "", "true", "active", "MAT-0001", "", "Title", "Default Title", "3.50", "1.00", "shopify", "20", "https://cdn.example/a.jpg"],
  ["", "red-cherry-shrimp", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "https://cdn.example/b.jpg"],
  ["Classic tee", "classic-tee", "", "Maple", "", "Apparel", "", "true", "active", "TEE-S", "'0123456789", "Size", "Small", "$25.00", "9", "shopify", "4", ""],
  ["", "classic-tee", "", "", "", "", "", "", "", "TEE-L", "", "", "Large", "25.00", "9", "shopify", "", ""],
  ["Gift card", "gift-card", "", "Maple", "Gift Cards", "", "", "true", "active", "", "", "Title", "Default Title", "50", "", "", "", ""],
];

// An older Shopify export: Handle and Variant columns
const SHOPIFY_OLD = [
  ["Handle", "Title", "Body (HTML)", "Vendor", "Type", "Option1 Name", "Option1 Value", "Variant SKU", "Variant Inventory Qty", "Variant Price", "Variant Barcode", "Image Src"],
  ["fish-food", "Fish Food", "", "Tetra", "Food", "Title", "Default Title", "FIN-0001", "3", "4.99", "8906074442598", "x.jpg"],
  ["fish-food", "", "", "", "", "", "", "", "", "", "", "y.jpg"],
];

// QuickBooks Online: Sales → Products and services → Export
const QUICKBOOKS = [
  ["Product/Service Name", "Sales Description", "SKU", "Type", "Sales Price / Rate", "Taxable", "Income Account", "Purchase Description", "Purchase Cost", "Expense Account", "Quantity On Hand", "Reorder Point", "Inventory Asset Account", "Quantity as-of Date", "Category"],
  ["Fish:Guppy Male", "", "GUP-0001", "Inventory", "8.00", "Yes", "Sales", "", "5.00", "Cost of Goods Sold", "5", "2", "Inventory Asset", "2026-12-01", "Livestock:Guppies"],
  ["Shrimp food", "", "", "Inventory", "$12.00", "Yes", "Sales", "", "5", "", "1.0", "", "", "", ""],
  ["Delivery", "", "", "Service", "10", "Yes", "Sales", "", "", "", "", "", "", "", ""],
  ["Aquarium setup", "", "", "Non-inventory", "40", "Yes", "Sales", "", "", "", "", "", "", "", "Services"],
];

describe("files from other apps", () => {
  it("knows which app made a file", () => {
    expect(sourceOf(SHOPIFY[0])).toBe("shopify");
    expect(sourceOf(SHOPIFY_OLD[0])).toBe("shopify");
    expect(sourceOf(QUICKBOOKS[0])).toBe("quickbooks");
    expect(sourceOf(["SKU", "Name", "Category", "Location", "On hand", "Unit"])).toBe("stavoz");
  });

  it("reads a Shopify export: one product per variant, prices, stock and barcodes, no image rows", () => {
    const { table, source } = fromOtherApps(SHOPIFY, "Back room");
    expect(source).toBe("shopify");
    const { rows, errors } = readProductRows(table, [], ["Back room"], CATS);
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.product.id, r.product.name, r.product.cat, r.product.loc, r.product.qty, r.product.unit, r.product.unitCost, r.product.price, r.product.supplier, r.product.barcode])).toEqual([
      ["MAT-0001", "Red Cherry Shrimp", "Shrimps", "Back room", 20, "pcs", 1, 3.5, "Green Water Aquatic", ""],
      ["TEE-S", "Classic tee, Small", "Apparel", "Back room", 4, "pcs", 9, 25, "Maple", "0123456789"],
      ["TEE-L", "Classic tee, Large", "Apparel", "Back room", 0, "pcs", 9, 25, "Maple", ""],
      [expect.stringMatching(/^GIF-0001$/), "Gift card", "Gift Cards", "Back room", 0, "pcs", 0, 50, "Maple", ""],
    ]);
  });

  it("reads an older Shopify export with Handle and Variant columns", () => {
    const { rows, errors } = readProductRows(fromOtherApps(SHOPIFY_OLD, "Main").table, [], ["Main"], CATS);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.product)).toMatchObject([{ id: "FIN-0001", name: "Fish Food", cat: "Food", qty: 3, price: 4.99, barcode: "8906074442598", supplier: "Tetra" }]);
  });

  it("reads a QuickBooks export: sub-categories and sub-items keep their own name, services are left out", () => {
    const { table, source, skipped } = fromOtherApps(QUICKBOOKS, "Aquarium 1");
    expect([source, skipped]).toEqual(["quickbooks", 1]);
    const { rows, errors } = readProductRows(table, [], ["Aquarium 1"], CATS);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.product)).toMatchObject([
      { id: "GUP-0001", name: "Guppy Male", cat: "Guppies", loc: "Aquarium 1", qty: 5, reorder: 2, unitCost: 5, price: 8 },
      { name: "Shrimp food", cat: "Uncategorized", qty: 1, unitCost: 5, price: 12 },
      { name: "Aquarium setup", cat: "Services", qty: 0, price: 40 },
    ]);
  });

  it("updates products that are already in Stavoz, matched by SKU", () => {
    const guppy: Product = { id: "GUP-0001", name: "Guppy Male", initial: "G", tint: "", cat: "Guppies", loc: "Aquarium 3", qty: 9, unit: "pcs", reorder: 0, unitCost: 4, supplier: "", barcode: "" };
    const { rows } = readProductRows(fromOtherApps(QUICKBOOKS, "Aquarium 1").table, [guppy], ["Aquarium 3", "Aquarium 1"], CATS);
    expect(rows[0]).toMatchObject({ isNew: false, product: { id: "GUP-0001", qty: 5, price: 8 } });
  });

  it("leaves a Stavoz file as it is", () => {
    const table = [["SKU", "Name"], ["A", "B"]];
    expect(fromOtherApps(table, "Main")).toEqual({ table, source: "stavoz", skipped: 0 });
  });

  it("a For Shopify export, imported back from Shopify, gives the same products", () => {
    const tee = { initial: "C", tint: "", cat: "Apparel", loc: "Main", unit: "pcs", reorder: 0, unitCost: 9, supplier: "", barcode: "", groupId: "TEE-S", price: 25 };
    const products: Product[] = [
      { ...tee, id: "TEE-S", name: "Classic tee, Small", option: "Small", qty: 4 },
      { id: "MAT-0001", name: "Red Cherry Shrimp", initial: "R", tint: "", cat: "Shrimps", loc: "Main", qty: 20, unit: "pcs", reorder: 0, unitCost: 1, price: 3.5, supplier: "", barcode: "" },
      { ...tee, id: "TEE-L", name: "Classic tee, Large", option: "Large", qty: 2 },
    ];
    const file = [SHOPIFY_HEADER, ...shopifyRows(products, "Maple")];
    const { rows, errors } = readProductRows(fromOtherApps(file, "Main").table, [], ["Main"], CATS);
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.product.id, r.product.name, r.product.qty, r.product.price])).toEqual([
      ["TEE-S", "Classic tee, Small", 4, 25],
      ["TEE-L", "Classic tee, Large", 2, 25],
      ["MAT-0001", "Red Cherry Shrimp", 20, 3.5],
    ]);
  });
});
