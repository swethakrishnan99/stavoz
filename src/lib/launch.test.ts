import { handleLaunches, launchTarget } from "./launch";

const here = new URL("https://stavoz.app/products/GUP-0003");

describe("opening the installed app again", () => {
  it("stays on the screen you were on when you click the icon", () => {
    expect(launchTarget("https://stavoz.app/dashboard", here)).toBeNull();
    expect(launchTarget("https://stavoz.app/products/GUP-0003", here)).toBeNull();
    expect(launchTarget(undefined, here)).toBeNull();
  });

  it("goes where a shortcut or link asks, in the same window", () => {
    expect(launchTarget("https://stavoz.app/scan", here)).toEqual({ path: "/scan", reload: false });
    expect(launchTarget("https://stavoz.app/settings?shopify=connected", here)).toEqual({ path: "/settings?shopify=connected", reload: false });
  });

  it("loads afresh for Shopify's signed links, and ignores other sites", () => {
    expect(launchTarget("https://stavoz.app/dashboard?shop=a.myshopify.com&hmac=x", here)).toEqual({ path: "/dashboard?shop=a.myshopify.com&hmac=x", reload: true });
    expect(launchTarget("https://evil.example/scan", here)).toBeNull();
  });

  it("moves the app there without reloading", () => {
    let consumer: (p: { targetURL?: string }) => void = () => {};
    const win = { launchQueue: { setConsumer: (c: typeof consumer) => (consumer = c) }, location: here, history: { pushState: vi.fn() }, dispatchEvent: vi.fn() } as unknown as Window;
    handleLaunches(win);
    consumer({ targetURL: "https://stavoz.app/scan" });
    expect(win.history.pushState).toHaveBeenCalledWith(null, "", "/scan");
    expect(win.dispatchEvent).toHaveBeenCalled();
  });
});
