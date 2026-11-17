import { bundleAvailable, bundleCost, margin } from "./bundles";

const items = [
  { id: "A", qty: 10, unitCost: 1 },
  { id: "B", qty: 7, unitCost: 2 },
];

describe("bundles", () => {
  it("counts whole bundles the items make", () => {
    expect(bundleAvailable([{ productId: "A", qty: 3 }, { productId: "B", qty: 1 }], items)).toBe(3);
    expect(bundleAvailable([{ productId: "B", qty: 2 }], items)).toBe(3);
    expect(bundleAvailable([{ productId: "MISSING", qty: 1 }], items)).toBe(0);
    expect(bundleAvailable([], items)).toBe(0);
  });

  it("adds up the cost and works out the margin", () => {
    expect(bundleCost([{ productId: "A", qty: 3 }, { productId: "B", qty: 1 }], items)).toBe(5);
    expect(margin(20, 5)).toBe(0.75);
    expect(margin(undefined, 5)).toBeNull();
  });
});
