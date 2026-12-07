import { nextSku, productHeader, productToRow, readProductRows, PRODUCT_CSV_HEADER } from "./productCsv";
import type { CustomField, Product } from "../types";

const flour: Product = {
  id: "ING-0012",
  name: "All-purpose flour, 10 kg",
  initial: "F",
  tint: "#F3E9D7",
  cat: "Ingredients",
  loc: "Pantry",
  qty: 6,
  unit: "bags",
  reorder: 10,
  unitCost: 18.5,
  supplier: "Prairie Mills",
};
const header = PRODUCT_CSV_HEADER;
const CATS = ["Ingredients", "Packaging", "Baked goods", "Supplies"];

describe("nextSku", () => {
  it("picks the next number for the category", () => {
    expect(nextSku([{ id: "ING-0012" }, { id: "ING-0003" }, { id: "PKG-0100" }], "Ingredients")).toBe("ING-0013");
    expect(nextSku([], "Packaging")).toBe("PKG-0001");
  });
});

describe("readProductRows", () => {
  it("reads its own export back unchanged", () => {
    const { rows, errors } = readProductRows([header, productToRow(flour).map(String)], [flour], ["Pantry"], CATS);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isNew: false, newLocation: false, product: { ...flour, barcode: "" } });
  });

  it("adds new products with a generated SKU and spots new locations", () => {
    const table = [header, ["", "Rye flour", "ingredients", "Back shelf", "8", "bags", "4", "$11.50", "", ""]];
    const { rows, errors } = readProductRows(table, [flour], ["Pantry"], CATS);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ isNew: true, newLocation: true, product: { id: "ING-0013", cat: "Ingredients", unitCost: 11.5, initial: "R" } });
  });

  it("matches location names without caring about case", () => {
    const table = [header, ["", "Rye flour", "Ingredients", "pantry", "8", "bags", "", "", "", ""]];
    expect(readProductRows(table, [], ["Pantry"], CATS).rows[0].product.loc).toBe("Pantry");
  });

  it("adds a category the business doesn't have yet", () => {
    const table = [header, ["", "Rubber duck", "Toys", "Pantry", "3", "pcs", "", "", "", ""]];
    expect(readProductRows(table, [], ["Pantry"], CATS).rows[0].product).toMatchObject({ cat: "Toys", id: "TOY-0001" });
  });

  it("explains what is wrong with a row", () => {
    const table = [header, ["", "", "", "", "-1", "", "x", "y", "", ""]];
    const { rows, errors } = readProductRows(table, [], [], CATS);
    expect(rows).toEqual([]);
    expect(errors[0].line).toBe(2);
    expect(errors[0].message).toMatch(/name is missing/);
    expect(errors[0].message).toMatch(/category is missing/);
    expect(errors[0].message).toMatch(/on hand must be a whole number/);
    expect(errors[0].message).toMatch(/unit cost must be a number/);
  });

  it("rejects duplicate SKUs and files with missing columns", () => {
    const dup = [header, productToRow(flour).map(String), productToRow(flour).map(String)];
    expect(readProductRows(dup, [flour], ["Pantry"], CATS).errors[0].message).toMatch(/appears twice/);
    expect(readProductRows([["Name", "Unit"]], [], [], CATS).errors[0].message).toBe("Missing columns: Category, Location, On hand. To update only some details, include a SKU column.");
    expect(readProductRows([], [], [], CATS).errors[0].message).toBe("The file is empty.");
  });
});

describe("updating only some columns", () => {
  const box: Product = { ...flour, id: "PKG-0100", name: "Cake box", cat: "Packaging", loc: "Back room", qty: 40, unit: "pcs", reorder: 20, unitCost: 0.8, supplier: "BoxCo" };

  it("changes just the cost, leaving location, stock and everything else alone", () => {
    const { rows, errors } = readProductRows([["SKU", "Unit cost"], ["ing-0012", "19.25"], ["PKG-0100", "$0.95"]], [flour, box], ["Pantry"], CATS);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.product)).toEqual([
      { ...flour, unitCost: 19.25, barcode: "" },
      { ...box, unitCost: 0.95, barcode: "" },
    ]);
    expect(rows.every((r) => !r.isNew && !r.newLocation)).toBe(true);
  });

  it("keeps what's there when a cell is empty", () => {
    const { rows } = readProductRows([["SKU", "Reorder at", "Supplier"], ["ING-0012", "", "North Mills"]], [flour], ["Pantry"], CATS);
    expect(rows[0].product).toMatchObject({ reorder: 10, supplier: "North Mills", qty: 6, loc: "Pantry" });
  });

  it("explains that an unknown SKU can't be added without the new-product columns", () => {
    const { rows, errors } = readProductRows([["SKU", "Unit cost"], ["ING-0099", "3"], ["", "4"]], [flour], ["Pantry"], CATS);
    expect(rows).toEqual([]);
    expect(errors).toEqual([
      { line: 2, message: "SKU ING-0099 isn't in your products. To add it as a new product, the file needs Name, Category, Location, On hand, Unit columns." },
      { line: 3, message: "No SKU. To add it as a new product, the file needs Name, Category, Location, On hand, Unit columns." },
    ]);
  });

  it("still checks the values it does change", () => {
    const { errors } = readProductRows([["SKU", "On hand", "Unit cost"], ["ING-0012", "2.5", "-1"]], [flour], ["Pantry"], CATS);
    expect(errors[0].message).toBe("All-purpose flour, 10 kg: on hand must be a whole number, 0 or more; unit cost must be a number, 0 or more.");
  });

  it("needs something to change besides the SKU, and skips blank lines", () => {
    expect(readProductRows([["SKU"], ["ING-0012"]], [flour], [], CATS).errors[0].message).toMatch(/nothing to update/);
    expect(readProductRows([["SKU", "Unit cost"], ["", ""], ["ING-0012", "20"]], [flour], [], CATS)).toMatchObject({ errors: [], rows: [{ line: 3 }] });
  });
});

describe("custom field columns", () => {
  const FIELDS: CustomField[] = [
    { id: "storage", name: "Storage", type: "choice", options: ["Dry", "Chilled"] },
    { id: "best", name: "Best before", type: "date" },
  ];
  const stored: Product = { ...flour, fields: { storage: "Dry", best: "2027-01-31", removed: "kept" } };

  it("exports a column per field and reads the file back", () => {
    expect(productHeader(FIELDS).slice(-2)).toEqual(["Storage", "Best before"]);
    const row = productToRow(stored, FIELDS);
    expect(row.slice(-2)).toEqual(["Dry", "2027-01-31"]);
    const { rows, errors } = readProductRows([productHeader(FIELDS), row.map(String)], [stored], ["Pantry"], CATS, FIELDS);
    expect(errors).toEqual([]);
    expect(rows[0].product.fields).toEqual({ storage: "Dry", best: "2027-01-31", removed: "kept" });
  });

  it("matches field names in any case, clears empty cells and reports bad values", () => {
    const table = [
      ["Name", "Category", "Location", "On hand", "Unit", "SKU", "storage", "BEST BEFORE"],
      ["Flour", "Ingredients", "Pantry", "3", "bags", "ING-0012", "chilled", ""],
      ["Salt", "Ingredients", "Pantry", "3", "bags", "", "Frozen", "soon"],
    ];
    const { rows, errors } = readProductRows(table, [stored], ["Pantry"], CATS, FIELDS);
    expect(rows[0].product.fields).toEqual({ storage: "Chilled", removed: "kept" });
    expect(errors).toEqual([{ line: 3, message: "Salt: storage must be one of: Dry, Chilled; best before must be a date (YYYY-MM-DD)." }]);
  });

  it("leaves field values alone when the file has no column for them", () => {
    const { rows } = readProductRows([header, productToRow(stored).map(String)], [stored], ["Pantry"], CATS, FIELDS);
    expect(rows[0].product.fields).toEqual(stored.fields);
  });
});

describe("selling price", () => {
  const item: Product = { id: "FOO-0001", name: "Shrimp Food", initial: "S", tint: "", cat: "Food", loc: "Storage", qty: 1, unit: "bags", reorder: 0, unitCost: 5, supplier: "", barcode: "", price: 12 };

  it("is exported, read back, and can be changed on its own", () => {
    const header = productHeader();
    expect(productToRow(item)[header.indexOf("Price")]).toBe(12);
    expect(readProductRows([header, productToRow(item).map(String)], [item], ["Storage"], ["Food"]).rows[0].product.price).toBe(12);
    expect(readProductRows([["SKU", "Price"], ["FOO-0001", "$13.50"]], [item], ["Storage"], ["Food"]).rows[0].product).toMatchObject({ price: 13.5, unitCost: 5 });
    expect(readProductRows([["SKU", "Price"], ["FOO-0001", "-1"]], [item], ["Storage"], ["Food"]).errors[0].message).toMatch(/price must be a number/);
  });
});
