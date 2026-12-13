import type { ImageSrc } from "./types";

export function srcUrl(src: ImageSrc | null): string | null {
  if (!src) return null;
  if (src.kind === "asset") return `/api/assets/${encodeURIComponent(src.assetId)}`;
  return `/api/library/${encodeURIComponent(src.sourceId)}/art`;
}

interface Entry {
  img: HTMLImageElement | null;
  promise: Promise<HTMLImageElement>;
  failed: boolean;
}
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();

export function onImageLoaded(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  const hit = cache.get(url);
  if (hit) return hit.promise;
  const entry: Entry = { img: null, failed: false, promise: null as unknown as Promise<HTMLImageElement> };
  entry.promise = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      entry.img = img;
      resolve(img);
      listeners.forEach((l) => l());
    };
    img.onerror = () => {
      entry.failed = true;
      reject(new Error(`Could not load ${url}`));
      listeners.forEach((l) => l());
    };
    img.src = url;
  });
  entry.promise.catch(() => undefined);
  cache.set(url, entry);
  return entry.promise;
}

/** The loaded image, or null (and loading starts) */
export function getImage(src: ImageSrc | null): HTMLImageElement | null {
  const url = srcUrl(src);
  if (!url) return null;
  const e = cache.get(url);
  if (!e) {
    loadImage(url);
    return null;
  }
  return e.img;
}

export function imageFailed(src: ImageSrc | null): boolean {
  const url = srcUrl(src);
  return !!url && !!cache.get(url)?.failed;
}

export async function preloadImages(srcs: (ImageSrc | null)[]): Promise<void> {
  await Promise.all(
    srcs.map((s) => {
      const u = srcUrl(s);
      return u ? loadImage(u).catch(() => null) : null;
    }),
  );
}
