import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";

const keyNumber = (label: string) => within(screen.getByRole("region", { name: "Key numbers" })).getByText(label).parentElement!.textContent;

describe("prices and bundles", () => {
  it("shows the selling price and margin", () => {
    renderApp(<App />, { route: "/products/BKD-0009" });
    expect(keyNumber("Selling price")).toMatch(/\$3\.75.*68% margin.*\$2\.55 profit each/);
  });

  it("sells the demo's gift box by taking its items out", async () => {
    renderApp(<App />, { route: "/products/BKD-0020" });
    const box = screen.getByRole("region", { name: "Bundle" });
    const croissants = () => Number(within(box).getByText("Croissant").closest("tr")!.textContent!.match(/(\d+) pcs/)![1]);
    const before = croissants();
    expect(keyNumber("Can sell")).toMatch(/\d+ boxes/);
    expect(screen.queryByRole("region", { name: "Update stock" })).not.toBeInTheDocument();

    await userEvent.click(within(box).getByRole("button", { name: /increase/i }));
    await userEvent.click(within(box).getByRole("button", { name: "Record 2 sold" }));
    expect(screen.getByRole("status")).toHaveTextContent("Recorded 2 sold.");
    expect(croissants()).toBe(before - 6);
  });
});
