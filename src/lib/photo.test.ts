import { photosFor } from "./photo";

describe("pictures for imported products", () => {
  it("loads them a few at a time and leaves out any that can't be had", async () => {
    let running = 0;
    let most = 0;
    const load = async (url: string) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return url.includes("broken") ? null : `photo of ${url}`;
    };
    const pictures = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`P${i}`, i === 4 ? "broken" : `pic${i}`]));
    const photos = await photosFor(pictures, load, 3);
    expect(Object.keys(photos)).toHaveLength(8);
    expect(photos.P4).toBeUndefined();
    expect(photos.P0).toBe("photo of pic0");
    expect(most).toBe(3);
  });
});
