import { changesOf, planImport } from "./importChanges";
import type { CustomField, ImportRow, Product } from "../types";

const flour: Product = { id: "ING-0012", name: "Flour", initial: "F", tint: "#fff", cat: "Ingredients", loc: "Pantry", qty: 6, unit: "bags", reorder: 10, unitCost: 12, supplier: "Prairie Mills", barcode: "", price: 20, fields: { f1: "Wheat" } };
const allergen: CustomField = { id: "f1", name: "Allergens", type: "text" } as CustomField;
const row = (product: Product, isNew = false): ImportRow => ({ line: 2, product, isNew, newLocation: false });

describe("what an import changes", () => {
  it("lists each changed field, old and new", () => {
    const after = { ...flour, unitCost: 14, qty: 8, supplier: "", price: undefined, fields: {} };
    expect(changesOf(flour, after, [allergen])).toEqual([
      { label: "On hand", from: "6 bags", to: "8 bags" },
      { label: "Unit cost", from: "$12.00", to: "$14.00" },
      { label: "Price", from: "$20.00", to: "(empty)" },
      { label: "Supplier", from: "Prairie Mills", to: "(empty)" },
      { label: "Allergens", from: "Wheat", to: "(empty)" },
    ]);
    expect(changesOf(flour, { ...flour }, [allergen])).toEqual([]);
  });

  it("splits rows into new, changed and already up to date", () => {
    const sugar = { ...flour, id: "ING-0020", name: "Sugar" };
    const plan = planImport([row({ ...flour, id: "NEW-1", name: "Salt" }, true), row({ ...flour, reorder: 12 }), row({ ...sugar })], [flour, sugar]);
    expect(plan.added.map((r) => r.product.name)).toEqual(["Salt"]);
    expect(plan.changed).toHaveLength(1);
    expect(plan.changed[0].changes).toEqual([{ label: "Reorder at", from: "10", to: "12" }]);
    expect(plan.same).toBe(1);
  });
});
