import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SyncBanner from "./SyncBanner";

const cloud = { linked: true, status: "error", error: "Saving to the cloud failed", syncNow: vi.fn(async () => {}) };
vi.mock("../state/inventoryContext", () => ({ useInventory: () => ({ cloud }) }));

describe("SyncBanner", () => {
  it("says plainly when changes aren't saved, and can try again", async () => {
    render(<SyncBanner />);
    expect(screen.getByRole("alert")).toHaveTextContent("Your latest changes aren't saved to the cloud.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(cloud.syncNow).toHaveBeenCalled();
  });

  it("stays hidden while saving works", () => {
    cloud.status = "synced";
    render(<SyncBanner />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
