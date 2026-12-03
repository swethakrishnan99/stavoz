import { act, renderHook } from "@testing-library/react";
import { INSTALL_STEPS, useInstallPrompt } from "./useInstallPrompt";

const AGENTS = {
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
};

function as(agent: string, touchPoints = 0) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
  Object.defineProperty(navigator, "maxTouchPoints", { value: touchPoints, configurable: true });
}

describe("installing Stavoz", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives the right steps for each browser, on phones and computers", () => {
    as(AGENTS.macSafari);
    expect(renderHook(() => useInstallPrompt()).result.current.how).toBe("mac-safari");
    as(AGENTS.macSafari, 5); // an iPad asking for the desktop site
    expect(renderHook(() => useInstallPrompt()).result.current.how).toBe("ios");
    as(AGENTS.iphone, 5);
    expect(renderHook(() => useInstallPrompt()).result.current.how).toBe("ios");
    as(AGENTS.windowsFirefox);
    expect(renderHook(() => useInstallPrompt()).result.current.how).toBe("firefox");
    as(AGENTS.macChrome);
    expect(renderHook(() => useInstallPrompt()).result.current.how).toBe("menu");
    expect(INSTALL_STEPS["mac-safari"]).toMatch(/File, then Add to Dock/);
    expect(INSTALL_STEPS.menu).toMatch(/install icon at the right of the address bar/);
  });

  it("offers the browser's own install dialog when Chrome or Edge allow it", async () => {
    as(AGENTS.macChrome);
    const { result } = renderHook(() => useInstallPrompt());
    const prompt = vi.fn(async () => {});
    const event = Object.assign(new Event("beforeinstallprompt"), { prompt, userChoice: Promise.resolve({ outcome: "accepted" as const }) });
    act(() => void window.dispatchEvent(event));
    expect(result.current.how).toBe("prompt");
    await act(async () => void (await result.current.install()));
    expect(prompt).toHaveBeenCalled();
    expect(result.current.how).toBe("installed");
  });
});
