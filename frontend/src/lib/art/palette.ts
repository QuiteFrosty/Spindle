// Pull 5-6 colours from an image (small k-means) and suggest readable text and
// spine colours (spec 5.3 / 13 "Color suggestions").
import { contrast, rgbToHex, type RGB } from "./color";
import { mulberry32 } from "./paths";

export function extractPalette(img: CanvasImageSource & { width: number; height: number }, k = 6): string[] {
  const S = 48;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data;
  const px: RGB[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
  if (!px.length) return [];
  const rnd = mulberry32(42);
  let centers: RGB[] = Array.from({ length: k }, () => px[Math.floor(rnd() * px.length)]);
  let counts = new Array(k).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = new Array(k).fill(0);
    for (const p of px) {
      let best = 0;
      let bd = Infinity;
      centers.forEach((c2, ci) => {
        const dd = (p[0] - c2[0]) ** 2 + (p[1] - c2[1]) ** 2 + (p[2] - c2[2]) ** 2;
        if (dd < bd) {
          bd = dd;
          best = ci;
        }
      });
      sums[best][0] += p[0];
      sums[best][1] += p[1];
      sums[best][2] += p[2];
      counts[best]++;
    }
    centers = centers.map((c2, ci) => (counts[ci] ? [sums[ci][0] / counts[ci], sums[ci][1] / counts[ci], sums[ci][2] / counts[ci]] : c2));
  }
  const ranked = centers.map((c2, i) => ({ c: rgbToHex(c2), n: counts[i] })).sort((a, b) => b.n - a.n);
  // drop near-duplicates
  const out: string[] = [];
  for (const r of ranked) if (r.n > 0 && out.every((o) => contrast(o, r.c) > 1.18)) out.push(r.c);
  return out.slice(0, 6);
}

export interface Suggestion {
  background: string;
  text: string;
  ratio: number;
}

/** Pairs of palette colours that read well together (contrast >= 4.5). */
export function suggestPairs(palette: string[]): Suggestion[] {
  const all = [...palette, "#ffffff", "#111111"];
  const out: Suggestion[] = [];
  for (const bg of palette) {
    let best: Suggestion | null = null;
    for (const fg of all) {
      if (fg === bg) continue;
      const r = contrast(bg, fg);
      if (!best || r > best.ratio || (r >= 4.5 && palette.includes(fg) && !palette.includes(best.text))) best = { background: bg, text: fg, ratio: r };
    }
    if (best) out.push(best);
  }
  return out;
}
