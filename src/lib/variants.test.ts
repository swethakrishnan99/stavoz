import { groupName, keepVariantsTogether, parseOptions, planVariants } from "./variants";
import type { Product } from "../types";

const tee: Product = { id: "RTL-0001", name: "Classic tee", initial: "T", tint: "#fff", cat: "Retail", loc: "Shop", qty: 12, unit: "shirts", reorder: 3, unitCost: 8, barcode: "123" };

describe("variants", () => {
  it("cleans up a list of options", () => {
    expect(parseOptions(" Small, medium;Large , small, ")).toEqual(["Small", "medium", "Large"]);
  });

  it("turns a product into the first variant and adds the others with no stock", () => {
    const { baseChanges, created } = planVariants(tee, [tee], ["Medium", "Large", "small"], "Small");
    expect(baseChanges).toEqual({ groupId: "RTL-0001", option: "Small", name: "Classic tee, Small" });
    expect(created.map((p) => [p.id, p.name, p.option, p.qty, p.barcode])).toEqual([
      ["RET-0001", "Classic tee, Medium", "Medium", 0, undefined],
      ["RET-0002", "Classic tee, Large", "Large", 0, undefined],
    ]);
    expect(created.every((p) => p.groupId === "RTL-0001" && p.unitCost === 8)).toBe(true);
  });

  it("knows the group's name and keeps variants next to each other", () => {
    const small = { ...tee, name: "Classic tee, Small", option: "Small", groupId: "RTL-0001" };
    const large = { ...tee, id: "RTL-0003", name: "Classic tee, Large", option: "Large", groupId: "RTL-0001" };
    const mug = { ...tee, id: "RTL-0002", name: "Mug" };
    expect(groupName(large)).toBe("Classic tee");
    expect(keepVariantsTogether([large, mug, small]).map((p) => p.id)).toEqual(["RTL-0003", "RTL-0001", "RTL-0002"]);
  });
});
