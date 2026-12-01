import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReceiveOrder from "./ReceiveOrder";
import { renderApp } from "../test/render";
import { useInventory } from "../state/inventoryContext";
import { useEffect } from "react";

// Places an order before showing the pop-up, like the Dashboard would
function WithOrder({ onDone, qty = 20, pack }: { onDone: (message: string) => void; qty?: number; pack?: { name: string; size: number } }) {
  const { placeOrder, orders, products } = useInventory();
  useEffect(() => {
    placeOrder({ po: 1046, productId: "ING-0031", item: "Unsalted butter, 454 g", supplier: "Dairyland Foods", qty, unit: "blocks", due: "2026-11-08", total: 139.8, note: "", ...(pack && { pack }) });
  }, [placeOrder, qty, pack]);
  const savedPack = <p>Pack: {JSON.stringify(products.find((p) => p.id === "ING-0031")?.pack ?? null)}</p>;
  if (!orders["ING-0031"]) return savedPack;
  return (
    <>
      <p>On hand: {products.find((p) => p.id === "ING-0031")?.qty}</p>
      {savedPack}
      <ReceiveOrder productId="ING-0031" onDone={onDone} onClose={() => {}} />
    </>
  );
}

describe("ReceiveOrder", () => {
  it("receives the ordered amount by default", async () => {
    const onDone = vi.fn();
    renderApp(<WithOrder onDone={onDone} />);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("On hand goes from 4 to 24 blocks.");
    await userEvent.click(screen.getByRole("button", { name: "Mark as received" }));
    expect(onDone).toHaveBeenCalledWith("Received 20 blocks of Unsalted butter, 454 g (PO #1046). On hand is now 24.");
  });

  it("warns about a short delivery", async () => {
    renderApp(<WithOrder onDone={() => {}} />);
    await screen.findByRole("dialog");
    const less = screen.getByRole("button", { name: "Decrease quantity" });
    await userEvent.click(less);
    await userEvent.click(less);
    expect(screen.getByText("2 short of the order.")).toBeInTheDocument();
  });

  const caseOf10 = { name: "case", size: 10 };

  it("counts a delivery ordered in cases in cases, and adds single units to stock", async () => {
    const onDone = vi.fn();
    renderApp(<WithOrder onDone={onDone} pack={caseOf10} />);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("20 blocks (2 cases)");
    expect(dialog).toHaveTextContent("cases = 20 blocks");
    await userEvent.click(screen.getByRole("button", { name: "Decrease quantity" }));
    expect(dialog).toHaveTextContent("case = 10 blocks");
    expect(dialog).toHaveTextContent("10 short of the order.");
    await userEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    await userEvent.click(screen.getByRole("button", { name: "Mark as received" }));
    expect(onDone).toHaveBeenCalledWith("Received 20 blocks (2 cases of 10) of Unsalted butter, 454 g (PO #1046). On hand is now 24.");
  });

  it("can switch to counting single units", async () => {
    const onDone = vi.fn();
    renderApp(<WithOrder onDone={onDone} pack={caseOf10} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "blocks" }));
    await userEvent.click(screen.getByRole("button", { name: "Decrease quantity" }));
    await userEvent.click(screen.getByRole("button", { name: "Mark as received" }));
    expect(onDone).toHaveBeenCalledWith("Received 19 blocks of Unsalted butter, 454 g (PO #1046). On hand is now 23. 1 still to come.");
  });

  it("sets a pack size while receiving and saves it to the product", async () => {
    const onDone = vi.fn();
    renderApp(<WithOrder onDone={onDone} qty={24} />);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Arrived in cases or boxes?" }));
    await userEvent.type(screen.getByLabelText("What the pack is called"), "box");
    await userEvent.type(screen.getByLabelText("How many in one pack"), "12");
    expect(screen.getByRole("dialog")).toHaveTextContent("boxes = 24 blocks");
    await userEvent.click(screen.getByRole("button", { name: "Mark as received" }));
    expect(onDone).toHaveBeenCalledWith("Received 24 blocks (2 boxes of 12) of Unsalted butter, 454 g (PO #1046). On hand is now 28.");
    expect(screen.getByText('Pack: {"name":"box","size":12}')).toBeInTheDocument();
  });
});
