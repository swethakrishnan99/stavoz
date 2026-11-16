// Recipes: what one batch of a product uses, so making a batch takes the ingredients out of stock
// and puts the finished product in, in one step.

import type { Product, Recipe } from "../types";

/** Quantities are kept to three decimals (0.05 of a bag, 1.25 jugs) */
export const round3 = (n: number) => Math.round(n * 1000) / 1000;

export interface RecipeLineInfo {
  productId: string;
  name: string;
  unit: string;
  per: number; // per batch
  needed: number; // for the batches asked
  onHand: number;
  short: number; // how much is missing (0 when there's enough)
  cost: number; // for the batches asked
}

/** What making `batches` batches would take, and what it costs */
export function planBatch(recipe: Recipe, products: Product[], batches: number) {
  const lines: RecipeLineInfo[] = recipe.lines.flatMap((l) => {
    const p = products.find((x) => x.id === l.productId);
    if (!p) return [];
    const needed = round3(l.qty * batches);
    return [{ productId: p.id, name: p.name, unit: p.unit, per: l.qty, needed, onHand: p.qty, short: round3(Math.max(0, needed - p.qty)), cost: needed * p.unitCost }];
  });
  const cost = lines.reduce((sum, l) => sum + l.cost, 0);
  const makes = round3(recipe.makes * batches);
  return { lines, makes, cost, costEach: makes > 0 ? cost / makes : 0, missing: lines.filter((l) => l.short > 0) };
}

/** Problems with a recipe before saving, or "" when it's fine */
export function checkRecipe(recipe: Recipe, productId: string): string {
  if (!(recipe.makes > 0)) return "Enter how many one batch makes.";
  if (recipe.lines.length === 0) return "Add at least one ingredient.";
  if (recipe.lines.some((l) => !l.productId)) return "Choose a product for every ingredient.";
  if (recipe.lines.some((l) => l.productId === productId)) return "A product can't be an ingredient of itself.";
  if (recipe.lines.some((l) => !(l.qty > 0))) return "Every ingredient needs an amount above 0.";
  if (new Set(recipe.lines.map((l) => l.productId)).size !== recipe.lines.length) return "Each ingredient can only be listed once.";
  return "";
}

/** Recipes for the demo bakery */
export const SAMPLE_RECIPES: Record<string, Recipe> = {
  // Sourdough loaf: 20 loaves from half a 20 kg bag of bread flour
  "BKD-0003": { makes: 20, lines: [{ productId: "ING-0018", qty: 0.5 }, { productId: "ING-0024", qty: 0.2 }, { productId: "PKG-0115", qty: 20 }] },
  "BKD-0004": { makes: 22, lines: [{ productId: "ING-0018", qty: 0.3 }, { productId: "ING-0024", qty: 0.1 }, { productId: "ING-0021", qty: 0.03 }, { productId: "PKG-0115", qty: 22 }] },
  "BKD-0006": {
    makes: 24,
    lines: [
      { productId: "ING-0012", qty: 0.4 },
      { productId: "ING-0031", qty: 2 },
      { productId: "ING-0008", qty: 0.5 },
      { productId: "ING-0052", qty: 0.1 },
      { productId: "ING-0033", qty: 0.25 },
      { productId: "ING-0021", qty: 0.05 },
    ],
  },
  "BKD-0009": {
    makes: 48,
    lines: [
      { productId: "ING-0012", qty: 0.5 },
      { productId: "ING-0031", qty: 4 },
      { productId: "ING-0007", qty: 0.25 },
      { productId: "ING-0021", qty: 0.1 },
      { productId: "ING-0033", qty: 0.5 },
      { productId: "ING-0052", qty: 0.2 },
    ],
  },
};
