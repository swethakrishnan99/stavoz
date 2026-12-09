import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ShopifyImport from "./ShopifyImport";
import { useInventory } from "../state/inventoryContext";
import { AuthContext, type Auth } from "../state/authContext";
import App from "../App";
import { renderApp } from "../test/render";
import { setConnectResultFrom } from "../lib/connectResult";
import { shopifyConnectUrl, shopifyPush, shopifyStatus, shouldRetryLaunch, takeShopifyLaunch } from "../lib/shopifyApi";

describe("Shopify in Settings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks to save the business to the cloud first", () => {
    renderApp(<App />, { route: "/settings/apps?open=shopify" });
    expect(screen.getByRole("region", { name: "Shopify" })).toHaveTextContent("Sign in and save your business to the cloud first");
  });

  it("shows what happened on Shopify's page", () => {
    setConnectResultFrom("?shopify=connected");
    renderApp(<App />, { route: "/settings?shopify=connected" });
    expect(screen.getByRole("status")).toHaveTextContent("Shopify is connected. New orders will show up in Orders");
  });
});

describe("talking to the Shopify server", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("treats a missing server as not set up", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } })));
    expect(await shopifyStatus("b", "t")).toEqual({ configured: false });
  });

  it("sends the store's address with the business, and passes on the server's reason", async () => {
    const fetch = vi.fn(async () => reply({ error: "That doesn't look like a Shopify store address. It ends in .myshopify.com." }, 400));
    vi.stubGlobal("fetch", fetch);
    await expect(shopifyConnectUrl("biz", "maple bakery", "tok")).rejects.toThrow("ends in .myshopify.com");
    expect(fetch).toHaveBeenCalledWith("/api/shopify/connect", expect.objectContaining({ body: JSON.stringify({ businessId: "biz", shop: "maple bakery" }), headers: expect.objectContaining({ Authorization: "Bearer tok" }) }));
  });

  it("asks the server to send stock now", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ok: true, sent: 3, matched: 12 })));
    expect(await shopifyPush("biz", "tok")).toEqual({ ok: true, sent: 3, matched: 12 });
  });
});

describe("when Shopify opens Stavoz after installing the app", () => {
  afterEach(() => sessionStorage.clear());

  it("hands over what Shopify opened Stavoz with, once", () => {
    sessionStorage.setItem("stavoz.shopifyLaunch", "shop=stavoz-test.myshopify.com&hmac=abc");
    expect(takeShopifyLaunch()).toBe("shop=stavoz-test.myshopify.com&hmac=abc");
    expect(takeShopifyLaunch()).toBeNull();
  });

  it("asks Shopify again at most once every two minutes, so it can't loop", () => {
    expect(shouldRetryLaunch(1_000_000)).toBe(true);
    expect(shouldRetryLaunch(1_060_000)).toBe(false);
    expect(shouldRetryLaunch(1_130_000)).toBe(true);
  });
});

describe("importing products from Shopify", () => {
  afterEach(() => vi.unstubAllGlobals());

  function Count() {
    const { products } = useInventory();
    return <p data-testid="count">{products.length}</p>;
  }

  it("shows what will change, then adds and links the products", async () => {
    const fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [
            { variant: "1", item: "I1", product: "Lavender soap", productId: "P1", sku: "SOAP-1", onHand: 9, price: 6, tracked: true },
            { variant: "2", item: "I2", product: "Gift wrap", productId: "P2", onHand: 0, tracked: false },
          ],
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetch);
    const auth = { status: "off", enabled: true, user: null, accessToken: async () => "tok" } as unknown as Auth;
    renderApp(
      <AuthContext.Provider value={auth}>
        <ShopifyImport businessId="biz" />
        <Count />
      </AuthContext.Provider>
    );
    const before = Number(screen.getByTestId("count").textContent);
    await userEvent.click(screen.getByRole("button", { name: "Import products" }));
    expect(await screen.findByText(/will be added/)).toHaveTextContent("1 new product will be added: Lavender soap");
    expect(screen.getByText(/Left out/)).toHaveTextContent("Gift wrap");
    expect(fetch).toHaveBeenCalledWith("/api/shopify/products", expect.objectContaining({ body: JSON.stringify({ businessId: "biz" }) }));
    await userEvent.click(screen.getByRole("button", { name: "Import 1 product" }));
    expect(screen.getByTestId("count")).toHaveTextContent(String(before + 1));
    expect(screen.getByText(/Done: added 1 product/)).toBeInTheDocument();
  });
});
