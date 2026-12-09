import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import UpdateBanner from "./UpdateBanner";
import { updateReady } from "../lib/appUpdate";

describe("UpdateBanner", () => {
  it("stays hidden until a new version is ready, then switches on Refresh now", async () => {
    render(<UpdateBanner />);
    expect(screen.queryByText(/new version/)).not.toBeInTheDocument();
    const apply = vi.fn();
    act(() => updateReady(apply));
    expect(screen.getByRole("status")).toHaveTextContent("A new version of Stavoz is ready.");
    await userEvent.click(screen.getByRole("button", { name: "Refresh now" }));
    expect(apply).toHaveBeenCalled();
  });
});

describe("switching to a newer Stavoz without a flash", () => {
  it("only counts as unseen while the loading logo is up", async () => {
    const { loadingScreenUp, nothingShownYet } = await import("../lib/appUpdate");
    expect(nothingShownYet()).toBe(false);
    loadingScreenUp(true);
    expect(nothingShownYet()).toBe(true);
    loadingScreenUp(false);
    expect(nothingShownYet()).toBe(false);
    loadingScreenUp(false); // never below zero
    loadingScreenUp(true);
    expect(nothingShownYet()).toBe(true);
    loadingScreenUp(false);
  });
});
