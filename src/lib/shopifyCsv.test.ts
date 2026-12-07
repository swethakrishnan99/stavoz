import { shopifyRows, SHOPIFY_HEADER } from "./shopifyCsv";
import type { Product } from "../types";

const base = { initial: "G", tint: "", cat: "Guppies", loc: "Aquarium 3", unit: "pcs", reorder: 0, unitCost: 5, supplier: "", barcode: "" };
const col = (name: string) => SHOPIFY_HEADER.indexOf(name);

describe("export for Shopify", () => {
  it("writes each product as a Shopify draft with its SKU, barcode, price, cost and stock", () => {
    const [row] = shopifyRows([{ ...base, id: "FIN-0001", name: "Fish Food", cat: "Food", qty: 3, unitCost: 2, price: 4.5, barcode: "8906074442598" }], "Green Water Aquatic");
    expect(Object.fromEntries(SHOPIFY_HEADER.map((h, i) => [h, row[i]]))).toMatchObject({
      Title: "Fish Food", "URL handle": "fish-food", Vendor: "Green Water Aquatic", Type: "Food", Status: "draft",
      SKU: "FIN-0001", Barcode: "8906074442598", Price: "4.50", "Cost per item": "2.00", "Inventory tracker": "shopify", "Inventory quantity": "3",
    });
  });

  it("keeps variants together under one handle, and gives clashing names their own handle", () => {
    const products: Product[] = [
      { ...base, id: "TEE-S", name: "Classic tee, Small", groupId: "g", option: "Small", qty: 1 },
      { ...base, id: "CUP", name: "Classic tee", qty: 1 },
      { ...base, id: "TEE-L", name: "Classic tee, Large", groupId: "g", option: "Large", qty: 1 },
    ];
    const rows = shopifyRows(products, "Maple");
    expect(rows.map((r) => [r[col("Title")], r[col("URL handle")], r[col("Option1 name")], r[col("Option1 value")], r[col("SKU")]])).toEqual([
      ["Classic tee", "classic-tee", "Option", "Small", "TEE-S"],
      ["", "classic-tee", "", "Large", "TEE-L"],
      ["Classic tee", "classic-tee-2", "", "", "CUP"],
    ]);
  });

  it("leaves a bundle's stock to Shopify, since it comes from its items", () => {
    const [row] = shopifyRows([{ ...base, id: "KIT", name: "Starter kit", qty: 0, bundle: [{ productId: "A", qty: 1 }] }], "Maple");
    expect([row[col("Inventory tracker")], row[col("Inventory quantity")]]).toEqual(["", ""]);
  });
});
