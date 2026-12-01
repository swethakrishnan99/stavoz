import { inPacks, orderQty, packOf, plural, readPack, wholePacks } from "./packs";

const caseOf24 = { name: "case", size: 24 };

describe("packs", () => {
  it("names packs in the plural", () => {
    expect(plural("case", 3)).toBe("cases");
    expect(plural("box", 2)).toBe("boxes");
    expect(plural("tray", 2)).toBe("trays");
    expect(plural("battery", 2)).toBe("batteries");
    expect(plural("case", 1)).toBe("case");
  });

  it("says amounts in packs", () => {
    expect(inPacks(72, caseOf24)).toBe("3 cases");
    expect(inPacks(75, caseOf24)).toBe("3 cases + 3");
    expect(inPacks(10, caseOf24)).toBe("");
    expect(inPacks(72)).toBe("");
  });

  it("writes an order's quantity the way the supplier sells it", () => {
    expect(orderQty({ qty: 72, unit: "pcs", pack: caseOf24 })).toBe("3 cases of 24 (72 pcs)");
    expect(orderQty({ qty: 70, unit: "pcs", pack: caseOf24 })).toBe("70 pcs");
    expect(orderQty({ qty: 70, unit: "pcs" })).toBe("70 pcs");
  });

  it("rounds up to whole packs and ignores packs of one", () => {
    expect(wholePacks(50, caseOf24)).toBe(72);
    expect(wholePacks(48, caseOf24)).toBe(48);
    expect(wholePacks(50)).toBe(50);
    expect(packOf({ pack: { name: "case", size: 1 } })).toBeUndefined();
  });

  it("reads the pack fields of a form", () => {
    expect(readPack("", "case")).toEqual({});
    expect(readPack("12", " Box ")).toEqual({ pack: { name: "box", size: 12 } });
    expect(readPack("12", "")).toEqual({ pack: { name: "case", size: 12 } });
    expect(readPack("1", "case").error).toMatch(/2 or more/);
    expect(readPack("2.5", "case").error).toMatch(/2 or more/);
  });
});
