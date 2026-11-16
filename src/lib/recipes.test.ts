import { checkRecipe, planBatch } from "./recipes";
import type { Product } from "../types";

const product = (id: string, qty: number, unitCost: number, unit = "bags"): Product => ({
  id, name: id, initial: id[0], tint: "#fff", cat: "Ingredients", loc: "Pantry", qty, unit, reorder: 1, unitCost,
});

describe("recipes", () => {
  const products = [product("FLOUR", 1, 34), product("SALT", 0.1, 3)];
  const recipe = { makes: 20, lines: [{ productId: "FLOUR", qty: 0.5 }, { productId: "SALT", qty: 0.2 }] };

  it("works out what batches use and cost", () => {
    const plan = planBatch(recipe, products, 3);
    expect(plan.makes).toBe(60);
    expect(plan.lines.map((l) => l.needed)).toEqual([1.5, 0.6]);
    expect(plan.cost).toBeCloseTo(1.5 * 34 + 0.6 * 3);
    expect(plan.costEach).toBeCloseTo((1.5 * 34 + 0.6 * 3) / 60);
    expect(plan.missing.map((l) => [l.productId, l.short])).toEqual([["FLOUR", 0.5], ["SALT", 0.5]]);
  });

  it("checks a recipe before saving", () => {
    expect(checkRecipe(recipe, "LOAF")).toBe("");
    expect(checkRecipe({ ...recipe, makes: 0 }, "LOAF")).toMatch(/how many/);
    expect(checkRecipe({ makes: 1, lines: [] }, "LOAF")).toMatch(/at least one/);
    expect(checkRecipe({ makes: 1, lines: [{ productId: "LOAF", qty: 1 }] }, "LOAF")).toMatch(/itself/);
    expect(checkRecipe({ makes: 1, lines: [{ productId: "FLOUR", qty: 0 }] }, "LOAF")).toMatch(/above 0/);
    expect(checkRecipe({ makes: 1, lines: [{ productId: "FLOUR", qty: 1 }, { productId: "FLOUR", qty: 2 }] }, "LOAF")).toMatch(/once/);
  });
});
