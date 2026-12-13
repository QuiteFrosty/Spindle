// Photo filters (spec 5.3): grain, duotone, halftone, fade, "sun-bleached", plus
// basic colour controls. Grain and halftone are sized in millimetres so the
// preview and the 300 DPI print look alike.
import { hexToRgb, mix } from "./color";
import { mulberry32 } from "./paths";
import type { Filters, ImageLayer } from "./types";

export function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function hasFilters(f: Filters): boolean {
  return !!(f.brightness || f.contrast || f.saturation || f.duotone || f.fade || f.sunBleached || f.vignette || f.grain || f.halftone);
}

/** Crop/zoom/pan the image into a pw x ph canvas, then apply filters. */
export function renderImageRaster(
  img: CanvasImageSource & { width: number; height: number },
  layer: Pick<ImageLayer, "zoom" | "offsetX" | "offsetY" | "flipX" | "filters">,
  pw: number,
  ph: number,
  pxPerMm: number,
): HTMLCanvasElement {
  const c = newCanvas(pw, ph);
  const g = c.getContext("2d")!;
  const iw = img.width || 1;
  const ih = img.height || 1;
  const scale = Math.max(pw / iw, ph / ih) * Math.max(1, layer.zoom);
  const dw = iw * scale;
  const dh = ih * scale;
  const ox = dw - pw;
  const oy = dh - ph;
  const x = -ox / 2 - (layer.offsetX * ox) / 2;
  const y = -oy / 2 - (layer.offsetY * oy) / 2;
  g.imageSmoothingQuality = "high";
  if (layer.flipX) {
    g.translate(pw, 0);
    g.scale(-1, 1);
  }
  g.drawImage(img, x, y, dw, dh);
  g.setTransform(1, 0, 0, 1, 0, 0);
  applyFilters(c, layer.filters, pxPerMm);
  return c;
}

export function applyFilters(c: HTMLCanvasElement, f: Filters, pxPerMm: number, seed = 7): void {
  if (!hasFilters(f)) return;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const { width: w, height: h } = c;
  const id = g.getImageData(0, 0, w, h);
  const d = id.data;
  const br = f.brightness * 255 * 0.5;
  const ct = f.contrast >= 0 ? 1 + f.contrast * 1.5 : 1 + f.contrast;
  const sat = 1 + f.saturation;
  const duo = f.duotone ? [hexToRgb(f.duotone.dark), hexToRgb(f.duotone.light)] : null;
  const fade = f.fade;
  const bleach = f.sunBleached;
  const vig = f.vignette;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.sqrt(cx * cx + cy * cy);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    let r = d[i];
    let gg = d[i + 1];
    let b = d[i + 2];
    // brightness / contrast
    r = (r - 128) * ct + 128 + br;
    gg = (gg - 128) * ct + 128 + br;
    b = (b - 128) * ct + 128 + br;
    // saturation
    let l = 0.299 * r + 0.587 * gg + 0.114 * b;
    if (sat !== 1) {
      r = l + (r - l) * sat;
      gg = l + (gg - l) * sat;
      b = l + (b - l) * sat;
    }
    if (duo) {
      const t = Math.max(0, Math.min(1, l / 255));
      r = duo[0][0] + (duo[1][0] - duo[0][0]) * t;
      gg = duo[0][1] + (duo[1][1] - duo[0][1]) * t;
      b = duo[0][2] + (duo[1][2] - duo[0][2]) * t;
    }
    if (bleach) {
      l = 0.299 * r + 0.587 * gg + 0.114 * b;
      const s = 1 - 0.55 * bleach; // desaturate
      r = l + (r - l) * s;
      gg = l + (gg - l) * s;
      b = l + (b - l) * s;
      r = r * (1 - 0.25 * bleach) + 255 * 0.25 * bleach + 10 * bleach; // lift + warm highlights
      gg = gg * (1 - 0.22 * bleach) + 255 * 0.22 * bleach + 4 * bleach;
      b = b * (1 - 0.2 * bleach) + 255 * 0.2 * bleach - 6 * bleach;
      const shadow = Math.max(0, 1 - l / 110);
      gg += 12 * bleach * shadow; // cyan-ish shadows
      b += 16 * bleach * shadow;
    }
    if (fade) {
      const lift = 60 * fade;
      const k = 1 - 0.3 * fade;
      r = r * k + lift;
      gg = gg * k + lift;
      b = b * k + lift;
    }
    if (vig) {
      const x = p % w;
      const y = (p / w) | 0;
      const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / maxR;
      const v = 1 - vig * Math.max(0, dist - 0.35) * 1.4;
      r *= v;
      gg *= v;
      b *= v;
    }
    d[i] = r;
    d[i + 1] = gg;
    d[i + 2] = b;
  }
  g.putImageData(id, 0, 0);
  if (f.halftone) halftone(c, f.halftone, pxPerMm);
  if (f.grain) addGrain(c, f.grain, seed);
}

function halftone(c: HTMLCanvasElement, opt: NonNullable<Filters["halftone"]>, pxPerMm: number) {
  const { width: w, height: h } = c;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const src = g.getImageData(0, 0, w, h).data;
  const cell = Math.max(2, opt.cellMm * pxPerMm);
  const ang = (opt.angle * Math.PI) / 180;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  g.fillStyle = opt.paper;
  g.fillRect(0, 0, w, h);
  g.fillStyle = opt.ink;
  const diag = Math.sqrt(w * w + h * h);
  const n = Math.ceil(diag / cell) + 2;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      // grid point in rotated space, mapped back to image space around the centre
      const u = i * cell;
      const v = j * cell;
      const x = w / 2 + u * cos - v * sin;
      const y = h / 2 + u * sin + v * cos;
      if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
      const sx = Math.min(w - 1, Math.max(0, x | 0));
      const sy = Math.min(h - 1, Math.max(0, y | 0));
      const k = (sy * w + sx) * 4;
      const l = (0.299 * src[k] + 0.587 * src[k + 1] + 0.114 * src[k + 2]) / 255;
      const r = (cell / 2) * Math.sqrt(1 - l) * 1.25;
      if (r < 0.3) continue;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function addGrain(c: HTMLCanvasElement, amount: number, seed: number) {
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const id = g.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  const rnd = mulberry32(seed);
  const s = 70 * amount;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() + rnd() - 1) * s; // triangular noise, monochrome
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(id, 0, 0);
}

export const FILTER_PRESETS: { id: string; label: string; filters: Partial<Filters> }[] = [
  { id: "none", label: "Original", filters: {} },
  { id: "bleached", label: "Sun-bleached", filters: { sunBleached: 0.75, grain: 0.2 } },
  { id: "faded", label: "Faded film", filters: { fade: 0.5, saturation: -0.2, grain: 0.3, vignette: 0.3 } },
  { id: "mono", label: "Black & white", filters: { saturation: -1, contrast: 0.2, grain: 0.25 } },
  { id: "duo", label: "Duotone", filters: { duotone: { dark: "#1b1f3b", light: "#ff9e6d" } } },
  { id: "halftone", label: "Halftone", filters: { halftone: { cellMm: 1.4, angle: 45, ink: "#111111", paper: "#f4efe4" } } },
  { id: "punchy", label: "Punchy", filters: { contrast: 0.3, saturation: 0.3, vignette: 0.4 } },
];

export function duotoneFromPalette(palette: string[]): { dark: string; light: string } {
  const dark = palette[palette.length - 1] ?? "#1b1f3b";
  const light = palette[0] ?? "#ff9e6d";
  return { dark: mix(dark, "#000000", 0.4), light: mix(light, "#ffffff", 0.15) };
}
