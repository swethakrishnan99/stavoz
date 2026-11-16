import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { renderApp } from "../test/render";
import { goToMainSite } from "../lib/site";

vi.mock("../lib/site", async (original) => ({
  ...(await original<typeof import("../lib/site")>()),
  isDemoSite: () => true,
  isMainSite: () => false,
  goToMainSite: vi.fn(),
}));

describe("demo.stavoz.app", () => {
  beforeEach(() => vi.mocked(goToMainSite).mockClear());

  it("opens the demo bakery even with nothing chosen yet", async () => {
    renderApp(<App />, { route: "/", mode: null });
    expect(await screen.findByText("You're looking at a demo bakery with sample data.")).toBeInTheDocument();
  });

  it("sends sign-up to stavoz.app", async () => {
    renderApp(<App />, { route: "/signup" });
    await waitFor(() => expect(goToMainSite).toHaveBeenCalledWith("/signup"));
  });

  it("sends Set up my business to stavoz.app's sign-up page", async () => {
    renderApp(<App />, { route: "/dashboard" });
    await userEvent.click(screen.getByRole("button", { name: "Set up my business" }));
    expect(goToMainSite).toHaveBeenCalledWith("/signup");
  });
});
