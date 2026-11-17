import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

describe("variants on a product's page", () => {
  it("shows the demo's cake box sizes", () => {
    renderApp(<App />, { route: "/products/PKG-0104" });
    const box = screen.getByRole("region", { name: "Variants" });
    expect(within(box).getByText("8 in")).toBeInTheDocument();
    expect(within(box).getByText("10 in")).toBeInTheDocument();
  });

  it("adds sizes to a product", async () => {
    renderApp(<App />, { route: "/products/PKG-0120" });
    await userEvent.click(screen.getByRole("button", { name: "Add sizes or colours" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Other sizes or colours/), "16 oz, 20 oz");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add variants" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Enter which size or colour");
    await userEvent.type(within(dialog).getByLabelText(/This one is/), "12 oz");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add variants" }));

    expect(screen.getByRole("status")).toHaveTextContent("Added 2 variants");
    const box = screen.getByRole("region", { name: "Variants" });
    expect(within(box).getAllByRole("listitem").map((b) => b.textContent)).toEqual([expect.stringContaining("16 oz"), expect.stringContaining("20 oz"), expect.stringContaining("12 oz")]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Coffee cups, 12 oz");
  });
});
