import { screen } from "@testing-library/react";
import App from "../App";
import { renderApp } from "../test/render";

describe("help", () => {
  it("opens the answer a link from the app points to", () => {
    renderApp(<App />, { route: "/help#shopify-location" });
    const answer = screen.getByText("Which Shopify location does Stavoz update?").closest("details")!;
    expect(answer).toHaveAttribute("open");
    expect(answer).toHaveTextContent(/Your other Shopify locations are never changed/);
    expect(screen.getByText("How do I connect my Shopify store?").closest("details")).not.toHaveAttribute("open");
  });
});
