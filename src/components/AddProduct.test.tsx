import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AddProduct from "./AddProduct";
import { renderApp } from "../test/render";

describe("AddProduct", () => {
  it("checks the form before adding", async () => {
    const onAdd = vi.fn();
    renderApp(<AddProduct onAdd={onAdd} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(screen.getByText("Enter a product name.")).toBeInTheDocument();
    expect(screen.getByText("Enter a unit, like bags or pcs.")).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("adds a product with the next free SKU", async () => {
    const onAdd = vi.fn();
    renderApp(<AddProduct onAdd={onAdd} onClose={() => {}} />);
    await userEvent.type(screen.getByPlaceholderText("e.g. Rye flour, 5 kg"), "Rye flour, 5 kg");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="unit"]')!, "bags");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="qty"]')!, "8");
    await userEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: "ING-0075", name: "Rye flour, 5 kg", cat: "Ingredients", qty: 8, unit: "bags", initial: "R" }));
  });

  it("adds a new category from the form, and saves it for next time", async () => {
    const onAdd = vi.fn();
    renderApp(<AddProduct onAdd={onAdd} onClose={() => {}} />);
    const category = document.querySelector<HTMLSelectElement>('[name="cat"]')!;
    await userEvent.selectOptions(category, "+ New category…");
    await userEvent.type(screen.getByLabelText("New category name"), "Shrimp{Enter}");
    expect(category).toHaveValue("Shrimp");
    await userEvent.type(screen.getByPlaceholderText("e.g. Rye flour, 5 kg"), "Pumpkin shrimp");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="unit"]')!, "pcs");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="qty"]')!, "5");
    await userEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ cat: "Shrimp" }));
    expect(JSON.parse(localStorage.getItem("stocknest:v2:business") ?? "{}").categories).toContain("Shrimp");
  });
});

describe("after adding a product", () => {
  it("says so in a pop-up that can be closed, and the highlight fades by itself", async () => {
    const { default: App } = await import("../App");
    renderApp(<App />, { route: "/products" });
    await userEvent.click(screen.getAllByRole("button", { name: "Add product" })[0]);
    await userEvent.type(screen.getByPlaceholderText("e.g. Rye flour, 5 kg"), "Rye flour, 5 kg");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="unit"]')!, "bags");
    await userEvent.type(document.querySelector<HTMLInputElement>('[name="qty"]')!, "8");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add product" }));

    expect(screen.getByRole("status")).toHaveTextContent("Added Rye flour, 5 kg (ING-0075)");
    const row = within(screen.getByRole("table")).getByText("Rye flour, 5 kg").closest("tr")!;
    expect(row).toHaveClass("bg-success-100");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/Added Rye flour/)).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(6100));
    expect(row).not.toHaveClass("bg-success-100");
    vi.useRealTimers();
  });
});

describe("after editing a product", () => {
  it("lights up the edited row, then it fades by itself", async () => {
    const { default: App } = await import("../App");
    renderApp(<App />, { route: "/products" });
    const name = "All-purpose flour, 10 kg";
    const row = () => within(screen.getByRole("table")).getByText(name).closest("tr")!;
    await userEvent.click(within(row()).getByRole("button", { name: /^Edit / }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
    expect(row()).toHaveClass("bg-success-100");
    await act(() => vi.advanceTimersByTimeAsync(6100));
    expect(row()).not.toHaveClass("bg-success-100");
    vi.useRealTimers();
  });
});
