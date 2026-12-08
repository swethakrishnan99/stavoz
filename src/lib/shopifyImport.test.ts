import { planShopifyImport, productsAmong, SHOPIFY_CATEGORY, type ShopifyItem } from "./shopifyImport";
import type { Product } from "../types";

const product = (p: Partial<Product> & Pick<Product, "id" | "name">): Product => ({ initial: p.name[0], tint: "#eee", cat: "Baked goods", loc: "Front counter", qty: 5, unit: "pcs", reorder: 4, unitCost: 1, ...p });
const item = (i: Partial<ShopifyItem> & Pick<ShopifyItem, "variant" | "product">): ShopifyItem => ({ item: `I${i.variant}`, productId: `P${i.variant}`, onHand: 0, tracked: true, ...i });

describe("importing products from Shopify", () => {
  const products = [
    product({ id: "BKD-0009", name: "Croissant", qty: 30 }),
    product({ id: "BKD-0006", name: "Cinnamon roll", barcode: "0 62000 41237 5" }),
    product({ id: "BKD-0003", name: "Sourdough", shopify: { variant: "77", item: "I77" } }),
  ];
  const categories = ["Baked goods", "Packaging"];

  it("links products Stavoz already has by SKU or barcode, keeping Stavoz's stock", () => {
    const plan = planShopifyImport(
      [item({ variant: "1", product: "Croissant", sku: "bkd-0009", onHand: 3 }), item({ variant: "2", product: "Roll", barcode: "062000412375" }), item({ variant: "77", product: "Sourdough" })],
      products,
      categories,
      ["Front counter"]
    );
    expect(plan.added).toEqual([]);
    expect(plan.linked.map((l) => [l.product.id, l.by, l.product.qty, l.product.shopify])).toEqual([
      ["BKD-0009", "SKU", 30, { variant: "1", item: "I1" }],
      ["BKD-0006", "barcode", 5, { variant: "2", item: "I2" }],
    ]);
    expect(plan.already).toBe(1);
    expect(plan.rows.every((r) => !r.isNew)).toBe(true);
  });

  it("brings Shopify's pictures for products without a photo, never over one they already have", () => {
    const pic = (n: string) => `https://cdn.shopify.com/s/files/${n}.jpg`;
    const plan = planShopifyImport(
      [
        item({ variant: "1", product: "Croissant", sku: "BKD-0009", image: pic("croissant") }),
        item({ variant: "2", product: "Roll", barcode: "062000412375", image: pic("roll") }),
        item({ variant: "3", product: "Tea towel", sku: "TEA-1", image: pic("towel") }),
        item({ variant: "4", product: "Sticker", sku: "STK-1" }),
      ],
      [{ ...products[0], photo: "data:image/jpeg;base64,mine" }, products[1]],
      categories,
      ["Front counter"]
    );
    expect(plan.pictures).toEqual({ "BKD-0006": pic("roll"), "TEA-1": pic("towel") });
  });

  it("gives products linked before (without a photo) their Shopify picture, and changes nothing else", () => {
    const linked = product({ id: "AQ-1", name: "Air pump", qty: 7, shopify: { variant: "5", item: "I5" } });
    const plan = planShopifyImport([item({ variant: "5", product: "Air pump", image: "https://cdn.shopify.com/a.jpg" }), item({ variant: "77", product: "Sourdough", image: "https://cdn.shopify.com/s.jpg" })], [linked, { ...products[2], photo: "data:mine" }], categories, ["Front counter"]);
    expect(plan.pictureOnly.map((p) => p.id)).toEqual(["AQ-1"]);
    expect(plan.pictures).toEqual({ "AQ-1": "https://cdn.shopify.com/a.jpg" });
    expect(plan.rows).toEqual([]);
    expect(plan.already).toBe(2);
  });

  it("counts sizes of one product once", () => {
    expect(productsAmong([product({ id: "A", name: "A", groupId: "G" }), product({ id: "B", name: "B", groupId: "G" }), product({ id: "C", name: "C" })])).toBe(2);
  });

  it("adds the rest with Shopify's stock, price and cost, and keeps free SKUs", () => {
    const plan = planShopifyImport(
      [
        item({ variant: "5", product: "Gift card holder", sku: "GFT-9", type: "Packaging", onHand: 12, price: 4, cost: 0.5, barcode: "123456789" }),
        item({ variant: "6", product: "Tea towel", sku: "bkd-0009", onHand: 2 }),
        item({ variant: "7", product: "Sticker" }),
      ],
      [products[0]],
      categories,
      ["Front counter", "Back room"]
    );
    expect(plan.linked.map((l) => l.product.id)).toEqual(["BKD-0009"]); // same SKU as the croissant

    expect(plan.added.map((p) => [p.id, p.name, p.cat, p.loc, p.qty, p.unit, p.unitCost, p.price, p.barcode])).toEqual([
      ["GFT-9", "Gift card holder", "Packaging", "Front counter", 12, "pcs", 0.5, 4, "123456789"],
      ["SHO-0001", "Sticker", SHOPIFY_CATEGORY, "Front counter", 0, "pcs", 0, undefined, undefined],
    ]);
  });

  it("makes several new variants of one Shopify product variants in Stavoz too", () => {
    const plan = planShopifyImport(
      [
        item({ variant: "10", productId: "P1", product: "Tote bag", option: "Blue", sku: "TOTE-B" }),
        item({ variant: "11", productId: "P1", product: "Tote bag", option: "Red", sku: "TOTE-R" }),
      ],
      [],
      [],
      []
    );
    expect(plan.added.map((p) => [p.id, p.name, p.groupId, p.option])).toEqual([
      ["TOTE-B", "Tote bag, Blue", "TOTE-B", "Blue"],
      ["TOTE-R", "Tote bag, Red", "TOTE-B", "Red"],
    ]);
    expect(plan.rows[0]).toMatchObject({ isNew: true, newLocation: true });
    expect(plan.added[0].loc).toBe("Main");
  });

  it("gives a new product its own SKU when Shopify's is already used here", () => {
    const plan = planShopifyImport([item({ variant: "30", product: "Day-old sourdough", sku: "BKD-0003" })], products, categories, ["Front counter"]);
    expect(plan.added.map((p) => p.id)).toEqual(["SHO-0001"]);
  });

  it("leaves out items whose stock Shopify doesn't count", () => {
    const plan = planShopifyImport([item({ variant: "20", product: "Gift wrap", option: "Gold", tracked: false })], [], categories, ["Front counter"]);
    expect(plan.rows).toEqual([]);
    expect(plan.untracked).toEqual(["Gift wrap, Gold"]);
  });
});
