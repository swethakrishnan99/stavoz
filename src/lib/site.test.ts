import { isDemoSite, isMainSite } from "./site";

describe("which Stavoz address this is", () => {
  it("knows the demo address", () => {
    expect(isDemoSite("demo.stavoz.app")).toBe(true);
    expect(isDemoSite("stavoz.app")).toBe(false);
    expect(isDemoSite("localhost")).toBe(false);
  });
  it("knows the main address, with or without www", () => {
    expect(isMainSite("stavoz.app")).toBe(true);
    expect(isMainSite("www.stavoz.app")).toBe(true);
    expect(isMainSite("demo.stavoz.app")).toBe(false);
    expect(isMainSite("stavoz.swethapt333.workers.dev")).toBe(false);
  });
});
