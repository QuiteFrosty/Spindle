// Layers -> DrawOps. All text layout happens here, once, using the browser's
// measurements of the bundled fonts; the canvas and PDF painters only draw.
import { metrics, measure, measureSpaced } from "./fonts";
import { getImage, imageFailed, srcUrl } from "./images";
import { renderImageRaster, newCanvas } from "./filters";
import { CanvasPainter, type Painter } from "./painter";
import type { PathCmd } from "./paths";
import { ellipsePath, linePath, rectPath, ringPath, tapePath } from "./paths";
import { ptToMm } from "./specs";
import { renderTexture, TEXTURES } from "./textures";
import type {
  ArtContext,
  BlendMode,
  CanvasDoc,
  FontRef,
  ImageLayer,
  Layer,
  ShapeLayer,
  SpineLayer,
  TextLayer,
  TextureLayer,
  TracklistLayer,
} from "./types";

export type Matrix = [number, number, number, number, number, number];

export type DrawOp =
  | { k: "fill"; path: PathCmd[]; color: string; evenOdd?: boolean }
  | { k: "stroke"; path: PathCmd[]; color: string; width: number; dash?: number[] }
  | { k: "text"; text: string; x: number; y: number; font: FontRef; size: number; color: string }
  | {
      k: "raster";
      x: number;
      y: number;
      w: number;
      h: number;
      key: string;
      alpha: boolean;
      render: (pw: number, ph: number, pxPerMm: number) => HTMLCanvasElement | null;
    }
  | { k: "group"; m?: Matrix; alpha?: number; blend?: BlendMode; clip?: PathCmd[]; clipEvenOdd?: boolean; children: DrawOp[] };

export interface RenderOptions {
  mode: "screen" | "print";
  hidden?: Set<string>; // layer ids not to draw (e.g. while editing text)
}

export interface LayerLayout {
  ops: DrawOp[];
  w: number;
  h: number;
  minPt?: number; // smallest font size actually used (for the readability check)
  overflow?: boolean;
}

// ------------------------------------------------------------------ tokens

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function applyTokens(text: string, ctx: ArtContext): string {
  const d = ctx.date;
  const map: Record<string, string> = {
    title: ctx.title,
    subtitle: ctx.subtitle,
    performer: ctx.performer,
    notes: ctx.notes,
    year: String(d.getFullYear()),
    month: MONTHS[d.getMonth()],
    date: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
    count: String(ctx.tracks.length),
    tracks: `${ctx.tracks.length} ${ctx.tracks.length === 1 ? "track" : "tracks"}`,
    duration: formatMs(ctx.totalMs),
  };
  return text.replace(/\{(\w+)\}/g, (all, k: string) => (k in map ? map[k] : all));
}

export const TOKENS = ["{title}", "{subtitle}", "{performer}", "{date}", "{year}", "{month}", "{tracks}", "{duration}", "{notes}"];

// ------------------------------------------------------------------ helpers

function textRun(ops: DrawOp[], text: string, x: number, baseline: number, font: FontRef, size: number, spacing: number, color: string) {
  if (!text) return;
  if (!spacing) {
    ops.push({ k: "text", text, x, y: baseline, font, size, color });
    return;
  }
  let cx = x;
  for (const ch of Array.from(text)) {
    if (ch !== " ") ops.push({ k: "text", text: ch, x: cx, y: baseline, font, size, color });
    cx += measure(ch, font, size) + spacing;
  }
}

function truncate(text: string, font: FontRef, size: number, maxW: number): string {
  if (measure(text, font, size) <= maxW) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(chars.slice(0, mid).join("").trimEnd() + "…", font, size) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? chars.slice(0, lo).join("").trimEnd() + "…" : "";
}

function wrapLine(line: string, font: FontRef, size: number, spacing: number, maxW: number): string[] {
  const words = line.split(/(\s+)/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur + w;
    if (cur.trim() && measureSpaced(next.trimEnd(), font, size, spacing) > maxW) {
      out.push(cur.trimEnd());
      cur = w.trimStart();
    } else cur = next;
  }
  out.push(cur.trimEnd());
  return out;
}

export function layerMatrix(l: { x: number; y: number; w: number; h: number; rotation: number }): Matrix {
  const t = (l.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const cx = l.x + l.w / 2;
  const cy = l.y + l.h / 2;
  return [c, s, -s, c, cx - (c * l.w) / 2 + (s * l.h) / 2, cy - (s * l.w) / 2 - (c * l.h) / 2];
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ------------------------------------------------------------------ text

export function layoutText(l: TextLayer, ctx: ArtContext): LayerLayout {
  let text = applyTokens(l.text, ctx);
  if (l.uppercase) text = text.toUpperCase();
  let size = ptToMm(l.sizePt);
  let spacing = l.letterSpacing * size;
  let lines = text.split("\n");
  if (l.wrap) lines = lines.flatMap((ln) => wrapLine(ln, l.font, size, spacing, l.w));
  else if (l.fit) {
    const widest = Math.max(0, ...lines.map((ln) => measureSpaced(ln, l.font, size, spacing)));
    if (widest > l.w && widest > 0) {
      size *= l.w / widest;
      spacing = l.letterSpacing * size;
    }
  }
  const m = metrics(l.font);
  const lh = size * l.lineHeight;
  const ops: DrawOp[] = [];
  lines.forEach((ln, i) => {
    const lw = measureSpaced(ln, l.font, size, spacing);
    const x = l.align === "center" ? (l.w - lw) / 2 : l.align === "right" ? l.w - lw : 0;
    textRun(ops, ln, x, m.ascent * size + i * lh, l.font, size, spacing, l.color);
  });
  const h = Math.max(size * (m.ascent + m.descent), (lines.length - 1) * lh + size * (m.ascent + m.descent));
  const widest = Math.max(0, ...lines.map((ln) => measureSpaced(ln, l.font, size, spacing)));
  return { ops, w: l.w, h, minPt: (size * 72) / 25.4, overflow: widest > l.w + 0.01 };
}

// ------------------------------------------------------------------ tracklist

interface Row {
  n: number;
  title: string;
  artist: string;
  ms: number | null;
}

export function parseManual(text: string): Row[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line, i) => {
      let ms: number | null = null;
      const tm = line.match(/\s+(\d{1,2}):(\d{2})$/);
      if (tm) {
        ms = (parseInt(tm[1]) * 60 + parseInt(tm[2])) * 1000;
        line = line.slice(0, tm.index).trim();
      }
      line = line.replace(/^\d+[.)]\s*/, "");
      const [title, ...rest] = line.split(/\s+[-–—]\s+/);
      return { n: i + 1, title: title ?? line, artist: rest.join(" - "), ms };
    });
}

export function layoutTracklist(l: TracklistLayer, ctx: ArtContext): LayerLayout {
  const rows: Row[] =
    l.source === "manual"
      ? parseManual(l.manual)
      : ctx.tracks.map((t) => ({ n: t.n, title: t.title, artist: t.artist, ms: t.durationMs }));
  const cols = l.columns;
  const gutter = 4;
  const cw = (l.w - gutter * (cols - 1)) / cols;
  const perCol = Math.ceil(rows.length / cols) || 1;
  const m = metrics(l.font);
  const artistFont: FontRef = { ...l.font, weight: Math.min(l.font.weight, 500) };
  const totalMs = rows.reduce((s, r) => s + (r.ms ?? 0), 0);
  const showTotal = l.showTotal && totalMs > 0;

  const rowH = (size: number) => size * (l.layout === "stacked" ? l.rowSpacing + 0.95 : l.rowSpacing);
  const needed = (size: number) => perCol * rowH(size) + (showTotal ? size * l.rowSpacing * 1.3 : 0) + size * m.descent;

  let sizePt = l.sizePt;
  if (l.autoFit) {
    while (sizePt > l.minSizePt && needed(ptToMm(sizePt)) > l.h) sizePt = Math.max(l.minSizePt, sizePt - 0.25);
  }
  const size = ptToMm(sizePt);
  const ops: DrawOp[] = [];
  const numText = (n: number) => (l.numbers === "padded" ? `${String(n).padStart(2, "0")}` : l.numbers === "plain" ? `${n}.` : "");
  const numW = l.numbers === "none" ? 0 : measure(l.numbers === "padded" ? "00" : `${Math.max(9, rows.length)}.`, l.font, size) + size * 0.7;
  const lenW = l.showLengths ? measure("00:00", artistFont, size) + size * 0.8 : 0;
  const sep = "  ";

  rows.forEach((r, i) => {
    const col = Math.floor(i / perCol);
    const row = i % perCol;
    const x0 = col * (cw + gutter);
    const top = row * rowH(size);
    const base = top + m.ascent * size;
    const avail = cw - numW - lenW;
    const num = numText(r.n);
    if (l.layout === "stacked") {
      if (num) ops.push({ k: "text", text: num, x: x0, y: base, font: l.font, size, color: l.accent });
      ops.push({ k: "text", text: truncate(r.title, l.font, size, avail), x: x0 + numW, y: base, font: l.font, size, color: l.color });
      if (l.showArtist && r.artist) {
        const as = size * 0.78;
        ops.push({ k: "text", text: truncate(r.artist, artistFont, as, avail), x: x0 + numW, y: base + size * 0.95, font: artistFont, size: as, color: l.accent });
      }
    } else {
      let title = r.title;
      let artist = l.showArtist && r.artist ? r.artist : "";
      const tw = () => measure(title, l.font, size) + (artist ? measure(sep + artist, artistFont, size) : 0);
      if (tw() > avail && artist) {
        const left = avail - measure(title, l.font, size) - measure(sep, artistFont, size);
        artist = left > size * 3 ? truncate(artist, artistFont, size, left) : "";
      }
      if (tw() > avail) title = truncate(title, l.font, size, avail);
      let x = x0;
      if (l.align === "center" && !l.showLengths) x = x0 + (cw - numW - tw()) / 2;
      if (num) ops.push({ k: "text", text: num, x, y: base, font: l.font, size, color: l.accent });
      ops.push({ k: "text", text: title, x: x + numW, y: base, font: l.font, size, color: l.color });
      if (artist) {
        ops.push({ k: "text", text: sep + artist, x: x + numW + measure(title, l.font, size), y: base, font: artistFont, size, color: l.accent });
      }
    }
    if (l.showLengths && r.ms != null) {
      const t = formatMs(r.ms);
      ops.push({ k: "text", text: t, x: x0 + cw - measure(t, artistFont, size), y: base, font: artistFont, size, color: l.accent });
    }
    if (l.lined) {
      const ly = top + rowH(size) - size * 0.18;
      ops.push({ k: "stroke", path: linePath(x0, ly, x0 + cw, ly), color: l.lineColor, width: 0.15 });
    }
  });
  if (showTotal) {
    const t = `${formatMs(totalMs)}`;
    const y = perCol * rowH(size) + size * l.rowSpacing * 0.9 + m.ascent * size * 0.3;
    ops.push({ k: "text", text: t, x: l.w - measure(t, artistFont, size), y, font: artistFont, size, color: l.accent });
  }
  return { ops, w: l.w, h: l.h, minPt: sizePt, overflow: needed(size) > l.h + 0.01 };
}

// ------------------------------------------------------------------ spine

export function layoutSpine(l: SpineLayer, ctx: ArtContext): LayerLayout {
  const ops: DrawOp[] = [];
  if (l.background) ops.push({ k: "fill", path: rectPath(0, 0, l.w, l.h), color: l.background });
  let text = applyTokens(l.text, ctx);
  if (l.uppercase) text = text.toUpperCase();
  const m = metrics(l.font);
  const margin = 4;
  const len = l.h - 2 * margin;
  let size = Math.min(ptToMm(l.sizePt), (l.w * 0.78) / (m.ascent + m.descent));
  let spacing = l.letterSpacing * size;
  let tw = measureSpaced(text, l.font, size, spacing);
  if (tw > len && tw > 0) {
    size *= len / tw;
    spacing = l.letterSpacing * size;
    tw = measureSpaced(text, l.font, size, spacing);
  }
  const angle = l.side === "left" ? -Math.PI / 2 : Math.PI / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const inner: DrawOp[] = [];
  const x = l.align === "center" ? -tw / 2 : l.align === "left" ? -len / 2 : len / 2 - tw;
  textRun(inner, text, x, ((m.ascent - m.descent) / 2) * size, l.font, size, spacing, l.color);
  ops.push({ k: "group", m: [c, s, -s, c, l.w / 2, l.h / 2], children: inner });
  return { ops, w: l.w, h: l.h, minPt: (size * 72) / 25.4 };
}

// ------------------------------------------------------------------ shapes

export function layoutShape(l: ShapeLayer): LayerLayout {
  const ops: DrawOp[] = [];
  let path: PathCmd[];
  let evenOdd = false;
  switch (l.shape) {
    case "ellipse":
      path = ellipsePath(l.w / 2, l.h / 2, l.w / 2, l.h / 2);
      break;
    case "line":
      path = linePath(0, l.h / 2, l.w, l.h / 2);
      ops.push({ k: "stroke", path, color: l.stroke ?? l.fill ?? "#000000", width: Math.max(0.05, l.strokeWidth || l.h) });
      return { ops, w: l.w, h: l.h };
    case "tape":
      path = tapePath(0, 0, l.w, l.h, hashStr(l.id));
      break;
    case "ring": {
      const r = Math.min(l.w, l.h) / 2;
      path = ringPath(l.w / 2, l.h / 2, r, Math.max(0, r - Math.max(0.2, l.radius)));
      evenOdd = true;
      break;
    }
    case "label":
      path = rectPath(0, 0, l.w, l.h, Math.min(l.h / 2, l.radius || l.h / 2));
      break;
    default:
      path = rectPath(0, 0, l.w, l.h, l.radius);
  }
  if (l.shadow > 0) {
    for (let i = 4; i >= 1; i--) {
      const g = 0.35 * i;
      ops.push({
        k: "fill",
        path: l.shape === "ellipse" ? ellipsePath(l.w / 2 + 0.5, l.h / 2 + 1, l.w / 2 + g, l.h / 2 + g) : rectPath(0.5 - g, 1 - g, l.w + 2 * g, l.h + 2 * g, l.radius + g),
        color: `rgba(0,0,0,${(0.07 * l.shadow).toFixed(3)})`,
      });
    }
  }
  if (l.fill) ops.push({ k: "fill", path, color: l.fill, evenOdd });
  if (l.stroke && l.strokeWidth > 0) ops.push({ k: "stroke", path, color: l.stroke, width: l.strokeWidth });
  return { ops, w: l.w, h: l.h };
}

// ------------------------------------------------------------------ images & textures

export function imageKey(l: ImageLayer): string {
  return `img|${srcUrl(l.src)}|${l.zoom.toFixed(3)}|${l.offsetX.toFixed(3)}|${l.offsetY.toFixed(3)}|${l.flipX}|${l.w.toFixed(2)}x${l.h.toFixed(2)}|${JSON.stringify(l.filters)}`;
}

export function layoutImage(l: ImageLayer, opts: RenderOptions): LayerLayout {
  const ops: DrawOp[] = [];
  const clip = l.radius > 0 ? rectPath(0, 0, l.w, l.h, l.radius) : undefined;
  const img = getImage(l.src);
  if (img) {
    const raster: DrawOp = {
      k: "raster", x: 0, y: 0, w: l.w, h: l.h, key: imageKey(l), alpha: false,
      render: (pw, ph, ppm) => renderImageRaster(img, l, pw, ph, ppm),
    };
    ops.push(clip ? { k: "group", clip, children: [raster] } : raster);
  } else if (opts.mode === "screen") {
    const path = clip ?? rectPath(0, 0, l.w, l.h);
    ops.push({ k: "fill", path, color: "#d8d2c6" });
    ops.push({ k: "stroke", path: linePath(0, 0, l.w, l.h), color: "#b9b1a2", width: 0.3 });
    ops.push({ k: "stroke", path: linePath(l.w, 0, 0, l.h), color: "#b9b1a2", width: 0.3 });
    if (l.src && imageFailed(l.src)) ops.push({ k: "fill", path: rectPath(0, 0, l.w, 2), color: "#c0392b" });
  }
  return { ops, w: l.w, h: l.h };
}

export function layoutTexture(l: TextureLayer): LayerLayout {
  return {
    ops: [{
      k: "raster", x: 0, y: 0, w: l.w, h: l.h, alpha: true,
      key: `tex|${l.texture}|${l.intensity}|${l.color}|${l.seed}|${l.w.toFixed(1)}x${l.h.toFixed(1)}`,
      render: (pw, ph, ppm) => renderTexture(l.texture, pw, ph, ppm, l.intensity, l.color, l.seed),
    }],
    w: l.w,
    h: l.h,
  };
}

export function defaultBlend(l: Layer): BlendMode {
  if (l.blend) return l.blend;
  if (l.type === "texture") return TEXTURES.find((t) => t.id === l.texture)?.blend ?? "normal";
  return "normal";
}

// ------------------------------------------------------------------ documents

export function layoutLayer(l: Layer, ctx: ArtContext, opts: RenderOptions): LayerLayout {
  switch (l.type) {
    case "text":
      return layoutText(l, ctx);
    case "tracklist":
      return layoutTracklist(l, ctx);
    case "spine":
      return layoutSpine(l, ctx);
    case "shape":
      return layoutShape(l);
    case "image":
      return layoutImage(l, opts);
    case "texture":
      return layoutTexture(l);
  }
}

export function layerOp(l: Layer, lay: LayerLayout): DrawOp {
  const box = { x: l.x, y: l.y, w: lay.w, h: lay.h, rotation: l.rotation };
  return { k: "group", m: layerMatrix(box), alpha: l.opacity, blend: defaultBlend(l), children: lay.ops };
}

export function bleedBox(doc: CanvasDoc) {
  const b = doc.bleedMm;
  return { x: -b, y: -b, w: doc.widthMm + 2 * b, h: doc.heightMm + 2 * b };
}

export function docClip(doc: CanvasDoc): { path: PathCmd[]; evenOdd: boolean } {
  if (doc.kind === "disc") {
    const c = doc.widthMm / 2;
    return { path: ringPath(c, c, (doc.discOuterMm ?? 118) / 2, (doc.discInnerMm ?? 41) / 2), evenOdd: true };
  }
  const bb = bleedBox(doc);
  return { path: rectPath(bb.x, bb.y, bb.w, bb.h), evenOdd: false };
}

export function docOps(doc: CanvasDoc, ctx: ArtContext, opts: RenderOptions): DrawOp[] {
  const clip = docClip(doc);
  const children: DrawOp[] = [{ k: "fill", path: clip.path, color: doc.background, evenOdd: clip.evenOdd }];
  for (const l of doc.layers) {
    if (!l.visible || opts.hidden?.has(l.id)) continue;
    children.push(layerOp(l, layoutLayer(l, ctx, opts)));
  }
  return [{ k: "group", clip: clip.path, clipEvenOdd: clip.evenOdd, children }];
}

// ------------------------------------------------------------------ drawing

const rasterCache = new Map<string, HTMLCanvasElement>();
const RASTER_CACHE_MAX = 60;

export function clearRasterCache() {
  rasterCache.clear();
}

export function drawOps(p: Painter, ops: DrawOp[]): void {
  for (const op of ops) {
    switch (op.k) {
      case "fill":
        p.fill(op.path, op.color, op.evenOdd);
        break;
      case "stroke":
        p.stroke(op.path, op.color, op.width, op.dash);
        break;
      case "text":
        p.text(op.text, op.x, op.y, op.font, op.size, op.color);
        break;
      case "raster": {
        const ppm = p.rasterPxPerMm();
        const pw = Math.max(1, Math.min(7000, Math.round(op.w * ppm)));
        const ph = Math.max(1, Math.min(7000, Math.round(op.h * ppm)));
        const key = `${op.key}|${pw}x${ph}`;
        let c = rasterCache.get(key);
        if (!c) {
          c = op.render(pw, ph, ppm) ?? undefined;
          if (c) {
            if (rasterCache.size >= RASTER_CACHE_MAX) rasterCache.delete(rasterCache.keys().next().value!);
            rasterCache.set(key, c);
          }
        } else {
          rasterCache.delete(key); // LRU: move to the end
          rasterCache.set(key, c);
        }
        if (c) p.image(c, op.x, op.y, op.w, op.h, op.alpha);
        break;
      }
      case "group":
        p.save();
        if (op.m) p.transform(...op.m);
        if (op.alpha != null && op.alpha < 1) p.multiplyAlpha(op.alpha);
        if (op.blend && op.blend !== "normal") p.setBlend(op.blend);
        if (op.clip) p.clip(op.clip, op.clipEvenOdd);
        drawOps(p, op.children);
        p.restore();
        break;
    }
  }
}

/** Render a whole surface to a canvas (thumbnails, PNG export, 3D textures). */
export function renderDocToCanvas(
  doc: CanvasDoc,
  ctx: ArtContext,
  pxPerMm: number,
  { bleed = false, mode = "print" as RenderOptions["mode"] } = {},
): HTMLCanvasElement {
  const b = bleed ? doc.bleedMm : 0;
  const c = newCanvas((doc.widthMm + 2 * b) * pxPerMm, (doc.heightMm + 2 * b) * pxPerMm);
  const g = c.getContext("2d")!;
  g.setTransform(pxPerMm, 0, 0, pxPerMm, b * pxPerMm, b * pxPerMm);
  // ensure rasters are rendered at the target resolution
  const painter = new CanvasPainterAt(g, pxPerMm);
  drawOps(painter, docOps(doc, ctx, { mode }));
  return c;
}

class CanvasPainterAt extends CanvasPainter {
  constructor(g: CanvasRenderingContext2D, private ppm: number) {
    super(g);
  }
  rasterPxPerMm() {
    return this.ppm;
  }
}
