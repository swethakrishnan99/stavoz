import { pickOrder } from "./pickOrder";
import type { Product, SalesLine } from "../types";

const product = (id: string, loc: string) => ({ id, name: id, loc }) as Product;
const line = (productId: string, name = productId): SalesLine => ({ productId, name, qty: 1, price: 1 }) as SalesLine;

describe("packing in walking order", () => {
  const products = [product("food", "Storage"), product("tetra", "Aquarium 1"), product("cobra", "Aquarium 2"), product("shrimp", "Aquarium 1"), product("odd", "Garage")];
  const places = ["Aquarium 1", "Aquarium 2", "Storage"];

  it("puts lines in the order the locations are listed, keeping the order's own order within one place", () => {
    const picks = pickOrder([line("food"), line("cobra"), line("tetra"), line("shrimp")], products, places);
    expect(picks.map((p) => [p.line.productId, p.location])).toEqual([
      ["tetra", "Aquarium 1"],
      ["shrimp", "Aquarium 1"],
      ["cobra", "Aquarium 2"],
      ["food", "Storage"],
    ]);
    expect(picks.map((p) => p.index)).toEqual([2, 3, 1, 0]);
  });

  it("puts unknown places after listed ones, and items without a place last", () => {
    const picks = pickOrder([line(""), line("odd"), line("food")], products, places);
    expect(picks.map((p) => p.location)).toEqual(["Storage", "Garage", undefined]);
  });
});
