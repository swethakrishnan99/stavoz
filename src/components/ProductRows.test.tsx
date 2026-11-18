import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("product list rows", () => {
  it("open the product from the name, or from anywhere in the row", async () => {
    renderApp(<App />, { route: "/products" });
    await userEvent.type(screen.getByPlaceholderText(/Search name/), "Croissant");
    const row = screen.getByRole("button", { name: /^Croissant/ }).closest("tr")!;
    await userEvent.click(within(row).getByText("Front counter"));
    expect(screen.getByRole("heading", { name: "Croissant", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Update stock" })).toBeInTheDocument();
  });

  it("still edits from the pencil without opening the product", async () => {
    renderApp(<App />, { route: "/products" });
    await userEvent.type(screen.getByPlaceholderText(/Search name/), "Croissant");
    await userEvent.click(screen.getByRole("button", { name: "Edit Croissant" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Products", level: 1 })).toBeInTheDocument();
  });
});
