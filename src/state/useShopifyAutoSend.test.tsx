import { renderHook, act } from "@testing-library/react";
import useShopifyAutoSend from "./useShopifyAutoSend";

const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

describe("sending stock to Shopify by itself", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends once, a few seconds after stock changes, when a store is connected", async () => {
    const fetch = vi.fn(async (url: string) => (url.endsWith("/status") ? reply({ configured: true, connected: true }) : reply({ ok: true, sent: 1, matched: 1 })));
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useShopifyAutoSend(async () => "tok"));
    act(() => {
      result.current("biz", ["movements"]);
      result.current("biz", ["products", "movements"]);
    });
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/shopify/status", "/api/shopify/push"]);
  });

  it("doesn't send for changes that don't touch stock, or when no store is connected", async () => {
    const fetch = vi.fn(async (url: string) => reply(url && { configured: true, connected: false }));
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useShopifyAutoSend(async () => "tok"));
    act(() => result.current("biz", ["suppliers", "settings"]));
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(fetch).not.toHaveBeenCalled();
    act(() => result.current("biz", ["movements"]));
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/shopify/status"]);
  });
});
