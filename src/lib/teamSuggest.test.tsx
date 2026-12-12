import { orderFor, teamSuggestions } from "./teamSuggest";
import type { SalesOrder } from "../types";

const sale = (id: string, number: string, customer: string) => ({ id, number, customer, channel: "Shopify", at: "2026-12-11T10:00", status: "toPack", lines: [{ productId: "A", name: "A", qty: 2, price: 1 }] }) as SalesOrder;
const sales = [sale("s1", "#1043", "Priya Raman"), sale("s2", "1012", "Corner Café")];
const members = [
  { id: "me", name: "Alex Moreau", role: "Owner" },
  { id: "p", name: "Priya Shah", role: "Staff" },
  { id: "j", name: "Jordan Lee", role: "Manager" },
];

describe("@ and # in team messages", () => {
  it("finds the order a #number points at, with or without the #", () => {
    expect(orderFor(sales, "#1043")?.id).toBe("s1");
    expect(orderFor(sales, "#1012")?.id).toBe("s2");
    expect(orderFor(sales, "#9999")).toBeUndefined();
  });

  it("suggests teammates for @ (not yourself) and orders for #", () => {
    expect(teamSuggestions("@", members, "me", sales).map((s) => s.insert)).toEqual(["@Priya", "@Jordan"]);
    expect(teamSuggestions("@jo", members, "me", sales).map((s) => s.insert)).toEqual(["@Jordan"]);
    expect(teamSuggestions("#10", members, "me", sales).map((s) => s.insert)).toEqual(["#1043", "#1012"]);
    expect(teamSuggestions("#corner", members, "me", sales).map((s) => s.insert)).toEqual(["#1012"]);
  });
});
