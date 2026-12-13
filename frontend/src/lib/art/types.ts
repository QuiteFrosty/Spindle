// The cover artwork model (spec section 9 / 13). Every length is in millimetres;
// font sizes are in points. Coordinates are measured from the TRIM corner, so
// bleed extends into negative x/y and past width/height.

export type SurfaceKind = "front" | "back" | "booklet" | "disc";
export type BlendMode = "normal" | "multiply" | "screen" | "overlay";
export type TemplateId = "minimal" | "collage" | "handwritten" | "retro-burn" | "polaroid" | "custom";

export interface FontRef {
  family: string;
  weight: number;
  italic?: boolean;
}

export type ImageSrc =
  | { kind: "asset"; assetId: string }
  | { kind: "track-art"; sourceId: string };

export interface Filters {
  brightness: number; // -1..1
  contrast: number; // -1..1
  saturation: number; // -1..1 (-1 = black and white)
  duotone: null | { dark: string; light: string };
  fade: number; // 0..1  lifted blacks, softer contrast
  sunBleached: number; // 0..1 warm, washed-out, cyan shadows
  vignette: number; // 0..1
  grain: number; // 0..1
  halftone: null | { cellMm: number; angle: number; ink: string; paper: string };
}

export const NO_FILTERS: Filters = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  duotone: null,
  fade: 0,
  sunBleached: 0,
  vignette: 0,
  grain: 0,
  halftone: null,
};

interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees, around the layer centre
  opacity: number; // 0..1
  visible: boolean;
  locked: boolean;
  blend?: BlendMode;
}

export interface ImageLayer extends LayerBase {
  type: "image";
  src: ImageSrc | null;
  zoom: number; // >= 1, 1 = cover the frame
  offsetX: number; // -1..1 pan within the overflow
  offsetY: number;
  flipX: boolean;
  radius: number; // corner radius (mm); >= min(w,h)/2 makes a circle
  filters: Filters;
}

export type TextAlign = "left" | "center" | "right";

export interface TextLayer extends LayerBase {
  type: "text";
  text: string; // may contain tokens such as {title} {year}
  font: FontRef;
  sizePt: number;
  color: string;
  align: TextAlign;
  lineHeight: number; // multiple of the font size
  letterSpacing: number; // em
  uppercase: boolean;
  wrap: boolean; // wrap words to the box width
  fit: boolean; // shrink long lines to the box width
}

export interface TracklistLayer extends LayerBase {
  type: "tracklist";
  source: "playlist" | "manual";
  manual: string; // one track per line: "Title - Artist 3:45"
  font: FontRef;
  sizePt: number; // largest size; auto-fit shrinks it
  minSizePt: number;
  autoFit: boolean;
  color: string;
  accent: string; // artist, numbers and lengths
  columns: 1 | 2;
  layout: "inline" | "stacked";
  numbers: "padded" | "plain" | "none";
  showArtist: boolean;
  showLengths: boolean;
  showTotal: boolean;
  lined: boolean; // ruled lines like a notebook
  lineColor: string;
  rowSpacing: number; // multiple of the font size
  align: "left" | "center";
}

export type ShapeKind = "rect" | "ellipse" | "line" | "tape" | "ring" | "label";

export interface ShapeLayer extends LayerBase {
  type: "shape";
  shape: ShapeKind;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number; // mm
  radius: number; // rect / label corner radius (mm); ring thickness
  shadow: number; // 0..1 soft drop shadow (polaroid frames)
}

export type TextureKind = "grain" | "paper" | "scratches" | "dust" | "coffee-ring" | "light-leak" | "halftone";

export interface TextureLayer extends LayerBase {
  type: "texture";
  texture: TextureKind;
  intensity: number; // 0..1
  color: string;
  seed: number;
}

export interface SpineLayer extends LayerBase {
  type: "spine";
  side: "left" | "right";
  text: string; // tokens allowed
  font: FontRef;
  sizePt: number;
  color: string;
  background: string | null;
  uppercase: boolean;
  letterSpacing: number;
  align: TextAlign;
}

export type Layer = ImageLayer | TextLayer | TracklistLayer | ShapeLayer | TextureLayer | SpineLayer;
export type LayerType = Layer["type"];

export interface CanvasDoc {
  kind: SurfaceKind;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  background: string;
  layers: Layer[];
  // disc face only: printable ring
  discInnerMm?: number;
  discOuterMm?: number;
  // back tray only
  spineMm?: number;
}

export interface ArtProject {
  version: 1;
  template: TemplateId;
  front: CanvasDoc;
  back: CanvasDoc; // includes both spines
  disc: CanvasDoc;
  booklet: CanvasDoc | null; // inside spread of a folded booklet (liner notes)
  palette: string[];
}

// What the art needs to know about the disc (tracklist, tokens)
export interface ArtTrack {
  n: number;
  title: string;
  artist: string;
  durationMs: number;
  sourceId?: string;
  hasArt?: boolean;
}

export interface ArtContext {
  title: string;
  subtitle: string;
  performer: string;
  notes: string;
  date: Date;
  tracks: ArtTrack[];
  totalMs: number;
}
