// Bundled fonts. The same TTF files are loaded into the browser (for the editor)
// and embedded into the PDF, and all text is measured once with the browser so
// screen and print lay out identically.
import type { FontRef } from "./types";

export interface FontFaceDef {
  weight: number;
  italic?: boolean;
  file: string;
}
export interface FontFamilyDef {
  family: string;
  label: string;
  category: "sans" | "serif" | "display" | "mono" | "hand";
  faces: FontFaceDef[];
}

export const FONTS: FontFamilyDef[] = [
  { family: "Inter", label: "Inter", category: "sans", faces: [{ weight: 400, file: "Inter_400Regular.ttf" }, { weight: 700, file: "Inter_700Bold.ttf" }] },
  { family: "Oswald", label: "Oswald", category: "sans", faces: [{ weight: 500, file: "Oswald_500Medium.ttf" }, { weight: 700, file: "Oswald_700Bold.ttf" }] },
  { family: "Bebas Neue", label: "Bebas Neue", category: "display", faces: [{ weight: 400, file: "BebasNeue_400Regular.ttf" }] },
  { family: "Archivo Black", label: "Archivo Black", category: "display", faces: [{ weight: 400, file: "ArchivoBlack_400Regular.ttf" }] },
  { family: "DM Serif Display", label: "DM Serif Display", category: "serif", faces: [{ weight: 400, file: "DMSerifDisplay_400Regular.ttf" }, { weight: 400, italic: true, file: "DMSerifDisplay_400Regular_Italic.ttf" }] },
  { family: "Libre Baskerville", label: "Libre Baskerville", category: "serif", faces: [{ weight: 400, file: "LibreBaskerville_400Regular.ttf" }, { weight: 400, italic: true, file: "LibreBaskerville_400Regular_Italic.ttf" }, { weight: 700, file: "LibreBaskerville_700Bold.ttf" }] },
  { family: "Space Mono", label: "Space Mono", category: "mono", faces: [{ weight: 400, file: "SpaceMono_400Regular.ttf" }, { weight: 700, file: "SpaceMono_700Bold.ttf" }] },
  { family: "Special Elite", label: "Special Elite (typewriter)", category: "mono", faces: [{ weight: 400, file: "SpecialElite_400Regular.ttf" }] },
  { family: "Caveat", label: "Caveat (handwriting)", category: "hand", faces: [{ weight: 400, file: "Caveat_400Regular.ttf" }, { weight: 700, file: "Caveat_700Bold.ttf" }] },
  { family: "Permanent Marker", label: "Permanent Marker", category: "hand", faces: [{ weight: 400, file: "PermanentMarker_400Regular.ttf" }] },
];

const CSS_PREFIX = "SP ";

export function resolveFace(ref: FontRef): { def: FontFamilyDef; face: FontFaceDef } {
  const def = FONTS.find((f) => f.family === ref.family) ?? FONTS[0];
  const italic = !!ref.italic;
  const candidates = def.faces.filter((f) => !!f.italic === italic);
  const pool = candidates.length ? candidates : def.faces;
  const face = pool.reduce((best, f) => (Math.abs(f.weight - ref.weight) < Math.abs(best.weight - ref.weight) ? f : best), pool[0]);
  return { def, face };
}

export function fontKey(ref: FontRef): string {
  const { face } = resolveFace(ref);
  return face.file;
}

export function cssFont(ref: FontRef, px: number): string {
  const { def, face } = resolveFace(ref);
  return `${face.italic ? "italic " : ""}${face.weight} ${px}px "${CSS_PREFIX}${def.family}"`;
}

export function fontUrl(file: string): string {
  return `/fonts/${file}`;
}

export function weightsFor(family: string): { weight: number; italic: boolean }[] {
  const def = FONTS.find((f) => f.family === family);
  return (def?.faces ?? []).map((f) => ({ weight: f.weight, italic: !!f.italic }));
}

let loading: Promise<void> | null = null;

/** Load every bundled face into the document (once). */
export function loadFonts(): Promise<void> {
  if (loading) return loading;
  if (typeof document === "undefined" || typeof FontFace === "undefined") return Promise.resolve();
  loading = Promise.all(
    FONTS.flatMap((def) =>
      def.faces.map(async (face) => {
        const ff = new FontFace(`${CSS_PREFIX}${def.family}`, `url(${fontUrl(face.file)})`, {
          weight: String(face.weight),
          style: face.italic ? "italic" : "normal",
        });
        try {
          await ff.load();
          document.fonts.add(ff);
        } catch (e) {
          console.warn("Font failed to load", face.file, e);
        }
      }),
    ),
  ).then(() => {
    metricCache.clear();
    widthCache.clear();
  });
  return loading;
}

// ------------------------------------------------------------------ measuring

let measureCtx: CanvasRenderingContext2D | null = null;
function ctx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const c = document.createElement("canvas");
    measureCtx = c.getContext("2d")!;
    (measureCtx as CanvasRenderingContext2D & { fontKerning: string }).fontKerning = "none";
  }
  return measureCtx;
}

const REF_PX = 100;
const widthCache = new Map<string, number>();
const metricCache = new Map<string, { ascent: number; descent: number }>();

/** Width in mm of `text` at `sizeMm` (no kerning, no letter spacing). */
export function measure(text: string, ref: FontRef, sizeMm: number): number {
  if (!text) return 0;
  const k = `${fontKey(ref)}|${text}`;
  let w = widthCache.get(k);
  if (w === undefined) {
    const c = ctx();
    c.font = cssFont(ref, REF_PX);
    w = c.measureText(text).width / REF_PX;
    if (widthCache.size > 20000) widthCache.clear();
    widthCache.set(k, w);
  }
  return w * sizeMm;
}

/** Ascent and descent as fractions of the font size. */
export function metrics(ref: FontRef): { ascent: number; descent: number } {
  const k = fontKey(ref);
  let m = metricCache.get(k);
  if (!m) {
    const c = ctx();
    c.font = cssFont(ref, REF_PX);
    const tm = c.measureText("Hxgjp");
    const ascent = (tm.fontBoundingBoxAscent ?? tm.actualBoundingBoxAscent ?? 80) / REF_PX;
    const descent = (tm.fontBoundingBoxDescent ?? tm.actualBoundingBoxDescent ?? 20) / REF_PX;
    m = { ascent: ascent || 0.8, descent: descent || 0.2 };
    metricCache.set(k, m);
  }
  return m;
}

export function measureSpaced(text: string, ref: FontRef, sizeMm: number, spacingMm: number): number {
  if (!spacingMm) return measure(text, ref, sizeMm);
  const chars = Array.from(text);
  return chars.reduce((s, ch) => s + measure(ch, ref, sizeMm), 0) + spacingMm * Math.max(0, chars.length - 1);
}
