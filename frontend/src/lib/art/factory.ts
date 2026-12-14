import { SPEC } from "./specs";
import type {
  ArtProject, CanvasDoc, FontRef, ImageLayer, Layer, LayerType, ShapeLayer, SpineLayer, SurfaceKind, TextLayer, TextureLayer,
  TracklistLayer,
} from "./types";
import { NO_FILTERS } from "./types";

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

const base = (name: string) => ({ id: uid(), name, rotation: 0, opacity: 1, visible: true, locked: false });

export function textLayer(p: Partial<TextLayer> = {}): TextLayer {
  return {
    ...base("Text"), type: "text", x: 10, y: 10, w: 100, h: 10, text: "{title}",
    font: { family: "Inter", weight: 700 }, sizePt: 18, color: "#111111", align: "left",
    lineHeight: 1.15, letterSpacing: 0, uppercase: false, wrap: false, fit: true, ...p,
  };
}

export function imageLayer(p: Partial<ImageLayer> = {}): ImageLayer {
  return {
    ...base("Image"), type: "image", x: -3, y: -3, w: 126, h: 126, src: null, zoom: 1, offsetX: 0, offsetY: 0,
    flipX: false, radius: 0, filters: { ...NO_FILTERS }, ...p,
  };
}

export function tracklistLayer(p: Partial<TracklistLayer> = {}): TracklistLayer {
  return {
    ...base("Track list"), type: "tracklist", x: 14, y: 24, w: 123, h: 80, source: "playlist", manual: "",
    font: { family: "Inter", weight: 400 }, sizePt: 9, minSizePt: 4.5, autoFit: true, color: "#111111", accent: "#666666",
    columns: 1, layout: "inline", numbers: "padded", showArtist: true, showLengths: true, showTotal: true,
    lined: false, lineColor: "#c9c2b4", rowSpacing: 1.55, align: "left", ...p,
  };
}

export function shapeLayer(p: Partial<ShapeLayer> = {}): ShapeLayer {
  return {
    ...base("Shape"), type: "shape", x: 20, y: 20, w: 40, h: 40, shape: "rect", fill: "#e4572e", stroke: null,
    strokeWidth: 0.5, radius: 0, shadow: 0, ...p,
  };
}

export function textureLayer(p: Partial<TextureLayer> = {}): TextureLayer {
  return {
    ...base("Texture"), type: "texture", x: -3, y: -3, w: 126, h: 126, texture: "grain", intensity: 0.5,
    color: "#6b4423", seed: Math.floor(Math.random() * 1e6), ...p,
  };
}

export function spineLayer(side: "left" | "right", font: FontRef, color: string, p: Partial<SpineLayer> = {}): SpineLayer {
  const { widthMm, heightMm, spineMm } = SPEC.back;
  return {
    ...base(side === "left" ? "Left spine" : "Right spine"), type: "spine", side,
    x: side === "left" ? 0 : widthMm - spineMm, y: 0, w: spineMm, h: heightMm, locked: false,
    text: "{title}  ·  {year}", font, sizePt: 7.5, color, background: null, uppercase: true, letterSpacing: 0.12,
    align: "center", ...p,
  };
}

export function emptyDoc(kind: SurfaceKind, background = "#ffffff"): CanvasDoc {
  switch (kind) {
    case "front":
      return { kind, ...SPEC.front, background, layers: [] };
    case "booklet":
      return { kind, ...SPEC.booklet, background, layers: [] };
    case "back":
      return { kind, widthMm: SPEC.back.widthMm, heightMm: SPEC.back.heightMm, bleedMm: SPEC.back.bleedMm, spineMm: SPEC.back.spineMm, background, layers: [] };
    case "disc":
      return { kind, widthMm: 120, heightMm: 120, bleedMm: 0, discOuterMm: SPEC.disc.discOuterMm, discInnerMm: SPEC.disc.discInnerMm, background, layers: [] };
  }
}

/** A new layer of `type`, placed sensibly on `doc`. */
export function newLayer(type: LayerType, doc: CanvasDoc, palette: string[]): Layer {
  const W = doc.widthMm;
  const H = doc.heightMm;
  const ink = palette[palette.length - 1] ?? "#111111";
  switch (type) {
    case "text":
      return textLayer({ x: W * 0.1, y: H * 0.4, w: W * 0.8, text: "New text", color: ink, align: "center" });
    case "image":
      return imageLayer({ x: W * 0.2, y: H * 0.2, w: W * 0.6, h: H * 0.6 });
    case "tracklist":
      return tracklistLayer({ x: W * 0.1, y: H * 0.15, w: W * 0.8, h: H * 0.7, color: ink });
    case "shape":
      return shapeLayer({ x: W / 2 - 20, y: H / 2 - 20, fill: palette[0] ?? "#e4572e" });
    case "texture":
      return textureLayer({ x: -doc.bleedMm, y: -doc.bleedMm, w: W + 2 * doc.bleedMm, h: H + 2 * doc.bleedMm });
    case "spine":
      return spineLayer("left", { family: "Inter", weight: 700 }, ink);
  }
}

export function cloneLayer<T extends Layer>(l: T): T {
  return { ...structuredClone(l), id: uid(), name: `${l.name} copy`, x: l.x + 3, y: l.y + 3 };
}

const LAYER_DEFAULTS: Record<LayerType, () => Layer> = {
  text: () => textLayer(),
  image: () => imageLayer(),
  tracklist: () => tracklistLayer(),
  shape: () => shapeLayer(),
  texture: () => textureLayer(),
  spine: () => spineLayer("left", { family: "Inter", weight: 700 }, "#111111"),
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function normalizeLayer(raw: unknown): Layer | null {
  if (!isObject(raw) || typeof raw.type !== "string" || !(raw.type in LAYER_DEFAULTS)) return null;
  const defaults = LAYER_DEFAULTS[raw.type as LayerType]();
  const layer = { ...defaults, ...raw } as Layer & Record<string, unknown>;
  if ("font" in defaults) layer.font = { ...defaults.font, ...(isObject(raw.font) ? raw.font : {}) } as FontRef;
  if (layer.type === "image") layer.filters = { ...NO_FILTERS, ...(isObject(raw.filters) ? raw.filters : {}) };
  if (typeof layer.id !== "string" || !layer.id) layer.id = uid();
  return layer;
}

function normalizeDoc(raw: unknown, kind: SurfaceKind): CanvasDoc {
  const doc: CanvasDoc = { ...emptyDoc(kind), ...(isObject(raw) ? raw : {}), kind };
  const layers = isObject(raw) && Array.isArray(raw.layers) ? raw.layers : [];
  doc.layers = layers.map(normalizeLayer).filter((l): l is Layer => l !== null);
  return doc;
}

/**
 * Make saved artwork safe to open: fills in anything missing (older versions, hand-edited
 * or partial .spindle files) and drops layers of unknown types. Returns null when there is
 * no usable artwork, so the studio starts a fresh design instead.
 */
export function normalizeArt(raw: unknown): ArtProject | null {
  if (!isObject(raw)) return null;
  const palette = Array.isArray(raw.palette) ? raw.palette.filter((c): c is string => typeof c === "string") : [];
  return {
    version: 1,
    template: typeof raw.template === "string" ? (raw.template as ArtProject["template"]) : "custom",
    front: normalizeDoc(raw.front, "front"),
    back: normalizeDoc(raw.back, "back"),
    disc: normalizeDoc(raw.disc, "disc"),
    booklet: isObject(raw.booklet) ? normalizeDoc(raw.booklet, "booklet") : null,
    palette: palette.length ? palette : ["#ffffff", "#111111"],
  };
}
