import { waitFor } from "@testing-library/react";
import App from "../App";
import { renderApp } from "../test/render";

describe("the tab and app window title", () => {
  it("names the screen inside the app", async () => {
    renderApp(<App />, { route: "/products" });
    await waitFor(() => expect(document.title).toBe("Products · Stavoz"));
  });

  it("names the product on its page", async () => {
    renderApp(<App />, { route: "/products/ING-0012" });
    await waitFor(() => expect(document.title).toBe("All-purpose flour, 10 kg · Stavoz"));
  });
});
