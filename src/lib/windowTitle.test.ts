import { windowTitle } from "./windowTitle";

describe("window title", () => {
  it("names the screen, short enough for an app's title bar", () => {
    expect(windowTitle("dashboard")).toBe("Dashboard · Stavoz");
    expect(windowTitle("sales")).toBe("Orders · Stavoz");
    expect(windowTitle("assistant")).toBe("Ask Stavoz");
    expect(windowTitle("product", "Tiger King Cobra Male")).toBe("Tiger King Cobra Male · Stavoz");
    expect(windowTitle("product")).toBe("Products · Stavoz");
  });
});
