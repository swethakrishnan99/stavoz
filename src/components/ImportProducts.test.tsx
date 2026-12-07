import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ImportProducts from "./ImportProducts";
import { renderApp } from "../test/render";

const csv = (text: string) => new File([text], "prices.csv", { type: "text/csv" });

describe("importing products", () => {
  it("shows what changes in each product, and leaves unticked ones alone", async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderApp(<ImportProducts onClose={() => {}} onDone={onDone} />);
    // Flour's cost stays the same; whole wheat flour and rye change
    const file = csv("SKU,Unit cost,Reorder at\nING-0012,18.50,10\nING-0015,23.00,4\nING-0018,9.99,\n");
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, file);

    const list = await screen.findByRole("list", { name: "Products the file changes" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText(/Whole wheat flour/)).toBeInTheDocument();
    expect(items[0]).toHaveTextContent("Unit cost: $21.00 → $23.00");
    expect(screen.getByText(/1 product already up to date/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import 2 products" })).toBeEnabled();

    await user.click(within(items[1]).getByRole("checkbox"));
    expect(screen.getByText(/1 product unticked/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import 1 product" }));
    expect(onDone).toHaveBeenCalledWith("Imported prices.csv: updated 1.");
  });

  it("can untick and tick everything at once", async () => {
    const user = userEvent.setup();
    renderApp(<ImportProducts onClose={() => {}} onDone={() => {}} />);
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, csv("SKU,Reorder at\nING-0012,99\nING-0015,99\n"));
    await user.click(await screen.findByRole("button", { name: "Untick all" }));
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Tick all" }));
    expect(screen.getByRole("button", { name: "Import 2 products" })).toBeEnabled();
  });
});
