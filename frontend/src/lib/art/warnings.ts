// Print checks (spec 13 "Smart features"): low-resolution images, text too small
// to read, text close to the trim, a track list that doesn't fit.
import { getImage } from "./images";
import { layoutLayer } from "./layout";
import { MIN_DPI, MIN_READABLE_PT, SAFE_MM } from "./specs";
import type { ArtContext, CanvasDoc, Layer } from "./types";

export interface Warning {
  layerId: string;
  level: "warn" | "info";
  message: string;
}

function corners(l: { x: number; y: number; w: number; h: number; rotation: number }) {
  const t = (l.rotation * Math.PI) / 180;
  const cx = l.x + l.w / 2;
  const cy = l.y + l.h / 2;
  return [
    [-l.w / 2, -l.h / 2], [l.w / 2, -l.h / 2], [l.w / 2, l.h / 2], [-l.w / 2, l.h / 2],
  ].map(([x, y]) => [cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)]);
}

export function imageDpi(l: Layer): number | null {
  if (l.type !== "image") return null;
  const img = getImage(l.src);
  if (!img) return null;
  const mmPerPx = Math.max(l.w / img.width, l.h / img.height) / Math.max(1, l.zoom);
  return 25.4 / mmPerPx;
}

export function checkDoc(doc: CanvasDoc, ctx: ArtContext): Warning[] {
  const out: Warning[] = [];
  for (const l of doc.layers) {
    if (!l.visible) continue;
    const dpi = imageDpi(l);
    if (dpi !== null && dpi < MIN_DPI) {
      out.push({ layerId: l.id, level: "warn", message: `${l.name}: prints at ${Math.round(dpi)} DPI (under ${MIN_DPI}); it may look soft.` });
    }
    if (l.type === "text" || l.type === "tracklist" || l.type === "spine") {
      const lay = layoutLayer(l, ctx, { mode: "print" });
      if (lay.minPt !== undefined && lay.minPt < MIN_READABLE_PT - 0.01) {
        out.push({ layerId: l.id, level: "warn", message: `${l.name}: text is ${lay.minPt.toFixed(1)} pt, too small to read once printed.` });
      }
      if (l.type === "tracklist" && lay.overflow) {
        out.push({ layerId: l.id, level: "warn", message: `${l.name}: not every track fits. Make the box taller, use two columns or a smaller font.` });
      }
      if (l.type !== "spine" && doc.kind !== "disc") {
        const box = { ...l, h: lay.h };
        const pts = corners(box);
        const safe = { x0: SAFE_MM, y0: SAFE_MM, x1: doc.widthMm - SAFE_MM, y1: doc.heightMm - SAFE_MM };
        if (doc.kind === "back") {
          safe.x0 = (doc.spineMm ?? 6.5) + 1.5;
          safe.x1 = doc.widthMm - (doc.spineMm ?? 6.5) - 1.5;
        }
        const outside = pts.some(([x, y]) => x < safe.x0 - 0.01 || y < safe.y0 - 0.01 || x > safe.x1 + 0.01 || y > safe.y1 + 0.01);
        if (outside) out.push({ layerId: l.id, level: "info", message: `${l.name}: crosses the safe margin${doc.kind === "back" ? " or a spine fold" : ""}; it may be trimmed.` });
      }
    }
  }
  return out;
}
