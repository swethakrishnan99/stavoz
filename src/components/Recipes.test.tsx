import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

const onHand = () => within(screen.getByRole("region", { name: "Key numbers" })).getByText("On hand").parentElement!.textContent;

describe("recipes on a product's page", () => {
  it("makes batches of sourdough: flour and bags out, loaves in", async () => {
    renderApp(<App />, { route: "/products/BKD-0003" });
    const recipe = screen.getByRole("region", { name: "Recipe" });
    expect(within(recipe).getByText(/One batch makes 20 loaves/)).toBeInTheDocument();
    const before = Number(onHand()!.match(/(\d+) loaves/)![1]);

    await userEvent.click(within(recipe).getByRole("button", { name: /increase/i }));
    await userEvent.click(within(recipe).getByRole("button", { name: "Make 40 loaves" }));

    expect(screen.getByRole("status")).toHaveTextContent("Made 40 loaves. The ingredients were taken out of stock.");
    expect(onHand()).toContain(`${before + 40} loaves`);
    const history = screen.getByRole("region", { name: "Stock history" });
    expect(within(history).getAllByText(/Made in-house/).length).toBeGreaterThan(0);
  });

  it("adds a recipe and refuses one without ingredients", async () => {
    renderApp(<App />, { route: "/products/ING-0012" });
    await userEvent.click(screen.getByRole("button", { name: "Add recipe" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/One batch makes/), "4");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save recipe" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a product for every ingredient.");

    await userEvent.selectOptions(within(dialog).getByLabelText("Ingredient 1"), "Sea salt, 1 kg");
    await userEvent.type(within(dialog).getByLabelText("Amount of ingredient 1"), "0.5");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save recipe" }));
    expect(screen.getByRole("region", { name: "Recipe" })).toHaveTextContent("One batch makes 4 bags");
  });
});
