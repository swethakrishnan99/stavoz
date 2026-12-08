/** Shrinks a photo to a small square-ish JPEG data URL (about 10–25 KB) so it fits in saved data. */
export function shrinkPhoto(file: Blob, size = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = size / Math.max(img.width, img.height);
      const w = Math.max(1, Math.round(img.width * Math.min(1, scale)));
      const h = Math.max(1, Math.round(img.height * Math.min(1, scale)));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file isn't a photo we can read."));
    };
    img.src = url;
  });
}

/** A Shopify product's picture as a photo, through /api/shopify/image; null if it can't be had */
export async function shopifyPhoto(url: string, size = 192): Promise<string | null> {
  try {
    const res = await fetch(`/api/shopify/image?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    return await shrinkPhoto(await res.blob(), size);
  } catch {
    return null;
  }
}

/** Pictures for several products, a few at a time; products whose picture can't be had are left out */
export async function photosFor(pictures: Record<string, string>, load = shopifyPhoto, together = 4): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const queue = Object.entries(pictures);
  await Promise.all(
    Array.from({ length: Math.min(together, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const photo = await load(next[1]);
        if (photo) out[next[0]] = photo;
      }
    })
  );
  return out;
}
