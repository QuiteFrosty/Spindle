// Templates (spec 5.3): each builds a full set of surfaces from the disc's data
// (title, tracks, album art) and a palette.
import { isDark, mix, readableOn } from "./color";
import { emptyDoc, imageLayer, shapeLayer, spineLayer, textLayer, textureLayer, tracklistLayer, uid } from "./factory";
import type { ArtProject, CanvasDoc, FontRef, ImageSrc, Layer, TemplateId } from "./types";
import { NO_FILTERS } from "./types";

export interface TemplateInput {
  artSources: string[]; // unique source ids that have album art, playlist order
  palette: string[];
  hero?: ImageSrc | null; // the main image chosen by the user
  trackCount: number;
}

export const TEMPLATES: { id: Exclude<TemplateId, "custom">; label: string; blurb: string }[] = [
  { id: "minimal", label: "Minimal", blurb: "Full-bleed image, small title" },
  { id: "collage", label: "Collage", blurb: "Grid of the tracks' album art" },
  { id: "handwritten", label: "Handwritten", blurb: "Lined mixtape track list" },
  { id: "retro-burn", label: "Retro Burn", blurb: "Hand-labeled CD-R, coffee ring" },
  { id: "polaroid", label: "Polaroid", blurb: "Photo frame with a caption" },
];

const FULL = { x: -3, y: -3, w: 126, h: 126 };
const BACK_FULL = { x: -3, y: -3, w: 157, h: 124 };

function heroSrc(inp: TemplateInput): ImageSrc | null {
  if (inp.hero) return inp.hero;
  return inp.artSources[0] ? { kind: "track-art", sourceId: inp.artSources[0] } : null;
}

/** Position of a child that should rotate together with a parent around the parent's centre. */
function rotateWith(parent: { x: number; y: number; w: number; h: number }, child: { x: number; y: number; w: number; h: number }, deg: number) {
  const t = (deg * Math.PI) / 180;
  const pcx = parent.x + parent.w / 2;
  const pcy = parent.y + parent.h / 2;
  const dx = child.x + child.w / 2 - pcx;
  const dy = child.y + child.h / 2 - pcy;
  const cx = pcx + dx * Math.cos(t) - dy * Math.sin(t);
  const cy = pcy + dx * Math.sin(t) + dy * Math.cos(t);
  return { ...child, x: cx - child.w / 2, y: cy - child.h / 2, rotation: deg };
}

function spines(font: FontRef, color: string, extra: Partial<Parameters<typeof spineLayer>[3]> = {}): Layer[] {
  return [spineLayer("left", font, color, extra), spineLayer("right", font, color, extra)];
}

function placeholderArt(doc: CanvasDoc, a: string, b: string): Layer[] {
  // Soft abstract shapes when there is no image yet
  return [
    shapeLayer({ name: "Glow", shape: "ellipse", x: 18, y: 8, w: 110, h: 110, fill: a, opacity: 0.9 }),
    shapeLayer({ name: "Glow 2", shape: "ellipse", x: -30, y: 52, w: 92, h: 92, fill: b, opacity: 0.85, blend: "screen" }),
    textureLayer({ name: "Grain", texture: "grain", intensity: 0.35, x: -doc.bleedMm, y: -doc.bleedMm, w: doc.widthMm + 2 * doc.bleedMm, h: doc.heightMm + 2 * doc.bleedMm, seed: 11 }),
  ];
}

function pal(inp: TemplateInput, fallback: string[]): string[] {
  return inp.palette.length >= 3 ? inp.palette : fallback;
}

function darkest(p: string[]): string {
  return [...p].sort((a, b) => (isDark(a) === isDark(b) ? 0 : isDark(a) ? -1 : 1))[0];
}

// ------------------------------------------------------------------ Minimal

function minimal(inp: TemplateInput): ArtProject {
  const p = pal(inp, ["#e4572e", "#f3a712", "#29335c", "#a8c686", "#0e0f19"]);
  const bg = mix(darkest(p), "#000000", 0.35);
  const fg = readableOn(bg, p.filter((c) => !isDark(c)));
  const accent = p.find((c) => !isDark(c) && c !== fg) ?? mix(fg, bg, 0.4);
  const hero = heroSrc(inp);
  const sans: FontRef = { family: "Inter", weight: 700 };

  const front = emptyDoc("front", bg);
  front.layers = hero
    ? [imageLayer({ ...FULL, name: "Cover image", src: hero })]
    : placeholderArt(front, p[0], p[1]);
  front.layers.push(
    textLayer({ name: "Title", x: 9, y: 93, w: 102, text: "{title}", font: sans, sizePt: 15, color: "#ffffff", letterSpacing: -0.01 }),
    textLayer({ name: "Subtitle", x: 9, y: 104.5, w: 102, text: "{subtitle}", font: { family: "Inter", weight: 400 }, sizePt: 7.5, color: "#ffffff", opacity: 0.85 }),
  );

  const back = emptyDoc("back", bg);
  back.layers = [
    textLayer({ name: "Title", x: 15, y: 11, w: 100, text: "{title}", font: sans, sizePt: 13, color: fg }),
    textLayer({ name: "Details", x: 15, y: 19.5, w: 120, text: "{tracks} · {duration} · {date}", font: { family: "Inter", weight: 400 }, sizePt: 6.5, color: accent }),
    tracklistLayer({ x: 15, y: 29, w: 121, h: 76, color: fg, accent, sizePt: 8.5 }),
    shapeLayer({ name: "Rule", shape: "line", x: 15, y: 26, w: 121, h: 0.6, stroke: accent, strokeWidth: 0.2, fill: null }),
    ...spines(sans, fg),
  ];

  const disc = emptyDoc("disc", bg);
  disc.layers = [
    ...(hero ? [imageLayer({ name: "Disc image", x: 0, y: 0, w: 120, h: 120, src: hero, opacity: 0.55, filters: { ...NO_FILTERS, saturation: -0.3 } })] : []),
    shapeLayer({ name: "Ring", shape: "ring", x: 12, y: 12, w: 96, h: 96, fill: fg, radius: 0.3, opacity: 0.6 }),
    textLayer({ name: "Title", x: 25, y: 84, w: 70, text: "{title}", font: sans, sizePt: 10, color: fg, align: "center" }),
    textLayer({ name: "Date", x: 25, y: 92, w: 70, text: "{date}", font: { family: "Inter", weight: 400 }, sizePt: 6, color: fg, align: "center", opacity: 0.8 }),
  ];
  return { version: 1, template: "minimal", front, back, disc, booklet: null, palette: p };
}

// ------------------------------------------------------------------ Collage

function collage(inp: TemplateInput): ArtProject {
  const p = pal(inp, ["#f4d35e", "#ee964b", "#f95738", "#0d3b66", "#faf0ca"]);
  const srcs = inp.artSources;
  const n = srcs.length >= 16 ? 4 : srcs.length >= 9 ? 3 : srcs.length >= 4 ? 2 : srcs.length >= 1 ? 1 : 0;
  const front = emptyDoc("front", "#111111");
  if (n === 0) front.layers = placeholderArt(front, p[0], p[2]);
  else {
    const cell = 126 / n;
    for (let i = 0; i < n * n; i++) {
      const r = Math.floor(i / n);
      const c = i % n;
      front.layers.push(imageLayer({ name: `Art ${i + 1}`, x: -3 + c * cell, y: -3 + r * cell, w: cell, h: cell, src: { kind: "track-art", sourceId: srcs[i % srcs.length] } }));
    }
  }
  const labelBg = "#fbf8f1";
  front.layers.push(
    shapeLayer({ name: "Label", shape: "rect", x: 12, y: 95, w: 96, h: 15, fill: labelBg, shadow: 0.6 }),
    textLayer({ name: "Title", x: 15, y: 98.4, w: 90, text: "{title}", font: { family: "Archivo Black", weight: 400 }, sizePt: 15, color: "#111111", align: "center", uppercase: true }),
  );

  const bg = "#121212";
  const accent = p.find((c) => !isDark(c)) ?? "#f4d35e";
  const back = emptyDoc("back", bg);
  const thumbs = srcs.slice(0, 6);
  thumbs.forEach((sid, i) => back.layers.push(imageLayer({ name: `Thumb ${i + 1}`, x: 15 + i * 20.5, y: 9, w: 19, h: 19, src: { kind: "track-art", sourceId: sid } })));
  back.layers.push(
    textLayer({ name: "Title", x: 15, y: thumbs.length ? 32 : 12, w: 121, text: "{title}", font: { family: "Archivo Black", weight: 400 }, sizePt: 11, color: "#ffffff", uppercase: true }),
    tracklistLayer({ x: 15, y: thumbs.length ? 41 : 22, w: 121, h: thumbs.length ? 66 : 86, color: "#f2f2f2", accent, columns: inp.trackCount > 12 ? 2 : 1, sizePt: 8, showLengths: inp.trackCount <= 12, layout: inp.trackCount > 12 ? "stacked" : "inline" }),
    ...spines({ family: "Archivo Black", weight: 400 }, "#ffffff", { background: null }),
  );

  const disc = emptyDoc("disc", "#111111");
  const ds = srcs.slice(0, 4);
  if (ds.length >= 4) ds.forEach((sid, i) => disc.layers.push(imageLayer({ name: `Art ${i + 1}`, x: (i % 2) * 60, y: Math.floor(i / 2) * 60, w: 60, h: 60, src: { kind: "track-art", sourceId: sid } })));
  else if (ds[0]) disc.layers.push(imageLayer({ name: "Art", x: 0, y: 0, w: 120, h: 120, src: { kind: "track-art", sourceId: ds[0] } }));
  disc.layers.push(
    shapeLayer({ name: "Label", shape: "label", x: 28, y: 86, w: 64, h: 11, fill: labelBg }),
    textLayer({ name: "Title", x: 30, y: 88.6, w: 60, text: "{title}", font: { family: "Archivo Black", weight: 400 }, sizePt: 9, color: "#111111", align: "center", uppercase: true }),
  );
  return { version: 1, template: "collage", front, back, disc, booklet: null, palette: p };
}

// ------------------------------------------------------------------ Handwritten

function handwritten(inp: TemplateInput): ArtProject {
  const paper = "#f4eedf";
  const ink = "#22304f";
  const red = "#b8322a";
  const hand: FontRef = { family: "Caveat", weight: 700 };
  const handLight: FontRef = { family: "Caveat", weight: 400 };
  const front = emptyDoc("front", paper);
  front.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...FULL, intensity: 0.7, color: "#f4eedf", seed: 3 }),
    ...Array.from({ length: 13 }, (_, i) =>
      shapeLayer({ name: `Rule ${i + 1}`, shape: "line", x: -3, y: 14 + i * 8.2, w: 126, h: 0.4, stroke: "#a9bdd8", strokeWidth: 0.18, fill: null, locked: true }),
    ),
    shapeLayer({ name: "Margin", shape: "line", x: -53, y: 59.8, w: 126, h: 0.4, rotation: 90, stroke: red, strokeWidth: 0.25, fill: null, opacity: 0.7 }),
    textLayer({ name: "Title", x: 12, y: 33, w: 100, text: "{title}", font: hand, sizePt: 40, color: ink, align: "center", rotation: -4, lineHeight: 1 }),
    shapeLayer({ name: "Underline", shape: "line", x: 25, y: 53, w: 72, h: 1, rotation: -3, stroke: red, strokeWidth: 0.7, fill: null }),
    textLayer({ name: "Subtitle", x: 20, y: 62, w: 84, text: "{subtitle}", font: handLight, sizePt: 18, color: ink, align: "center", rotation: -2 }),
    shapeLayer({ name: "Circle", shape: "ellipse", x: 66, y: 87, w: 42, h: 16, rotation: -6, fill: null, stroke: red, strokeWidth: 0.45 }),
    textLayer({ name: "Date", x: 68, y: 90.5, w: 38, text: "{date}", font: handLight, sizePt: 14, color: red, align: "center", rotation: -6 }),
    shapeLayer({ name: "Tape", shape: "tape", x: 42, y: -5, w: 36, h: 12, rotation: 2, fill: "#efe3b8", opacity: 0.75 }),
  ];
  const back = emptyDoc("back", paper);
  back.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...BACK_FULL, intensity: 0.7, color: "#f4eedf", seed: 4 }),
    shapeLayer({ name: "Margin", shape: "line", x: -41, y: 58.8, w: 124, h: 0.4, rotation: 90, stroke: red, strokeWidth: 0.25, fill: null, opacity: 0.6 }),
    textLayer({ name: "Title", x: 26, y: 7, w: 110, text: "{title}", font: hand, sizePt: 22, color: ink }),
    tracklistLayer({ x: 26, y: 20, w: 112, h: 90, font: handLight, sizePt: 13, minSizePt: 7, color: ink, accent: "#4d5d80", numbers: "plain", showLengths: false, showTotal: false, lined: true, lineColor: "#a9bdd8", rowSpacing: 1.35 }),
    ...spines(hand, ink, { uppercase: false, letterSpacing: 0, sizePt: 13 }),
  ];
  const disc = emptyDoc("disc", "#e9e9e6");
  disc.layers = [
    textLayer({ name: "Title", x: 22, y: 76, w: 76, text: "{title}", font: hand, sizePt: 26, color: ink, align: "center", rotation: -5 }),
    textLayer({ name: "Date", x: 30, y: 92, w: 60, text: "{date}", font: handLight, sizePt: 14, color: red, align: "center", rotation: -5 }),
  ];
  return { version: 1, template: "handwritten", front, back, disc, booklet: null, palette: pal(inp, [paper, ink, red, "#a9bdd8", "#efe3b8"]) };
}

// ------------------------------------------------------------------ Retro Burn

function retroBurn(inp: TemplateInput): ArtProject {
  const paper = "#f1efe9";
  const marker: FontRef = { family: "Permanent Marker", weight: 400 };
  const blackInk = "#151515";
  const silver = "#d3d6da";
  const front = emptyDoc("front", paper);
  front.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...FULL, intensity: 0.5, color: "#f1efe9", seed: 8 }),
    shapeLayer({ name: "CD-R", shape: "ellipse", x: 12, y: 10, w: 100, h: 100, fill: silver, stroke: "#b3b8be", strokeWidth: 0.3, shadow: 0.5 }),
    shapeLayer({ name: "Sheen", shape: "ellipse", x: 22, y: 20, w: 80, h: 80, fill: "#ffffff", opacity: 0.25 }),
    shapeLayer({ name: "Hub", shape: "ellipse", x: 45, y: 43, w: 34, h: 34, fill: "#e9ebee", stroke: "#bfc4ca", strokeWidth: 0.3 }),
    shapeLayer({ name: "Hole", shape: "ellipse", x: 54.5, y: 52.5, w: 15, h: 15, fill: paper }),
    textLayer({ name: "Title", x: 18, y: 23, w: 88, text: "{title}", font: marker, sizePt: 22, color: blackInk, align: "center", rotation: -6, lineHeight: 1 }),
    textLayer({ name: "Date", x: 38, y: 84, w: 50, text: "{date}", font: marker, sizePt: 10, color: blackInk, align: "center", rotation: -4 }),
    textureLayer({ name: "Coffee ring", texture: "coffee-ring", ...FULL, intensity: 0.9, color: "#6b4423", seed: 21 }),
    textureLayer({ name: "Dust", texture: "dust", ...FULL, intensity: 0.35, seed: 5 }),
    shapeLayer({ name: "Tape", shape: "tape", x: -6, y: 6, w: 34, h: 11, rotation: -38, fill: "#ece3c4", opacity: 0.8 }),
  ];
  const back = emptyDoc("back", paper);
  back.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...BACK_FULL, intensity: 0.5, color: "#f1efe9", seed: 9 }),
    textLayer({ name: "Title", x: 14, y: 8, w: 120, text: "{title}", font: marker, sizePt: 16, color: blackInk, rotation: -1 }),
    tracklistLayer({ x: 14, y: 22, w: 123, h: 88, font: marker, sizePt: 9.5, minSizePt: 5.5, color: blackInk, accent: "#555555", numbers: "plain", showLengths: true, showTotal: false, rowSpacing: 1.5 }),
    textureLayer({ name: "Coffee ring", texture: "coffee-ring", ...BACK_FULL, intensity: 0.55, color: "#6b4423", seed: 33 }),
    ...spines(marker, blackInk, { uppercase: false, letterSpacing: 0.02, sizePt: 9 }),
  ];
  const disc = emptyDoc("disc", silver);
  disc.layers = [
    shapeLayer({ name: "Sheen", shape: "ellipse", x: 10, y: 10, w: 100, h: 100, fill: "#ffffff", opacity: 0.25 }),
    textureLayer({ name: "Scratches", texture: "scratches", x: 0, y: 0, w: 120, h: 120, intensity: 0.35, seed: 2 }),
    textLayer({ name: "Title", x: 20, y: 76, w: 80, text: "{title}", font: marker, sizePt: 16, color: blackInk, align: "center", rotation: -7 }),
    textLayer({ name: "Date", x: 30, y: 92, w: 60, text: "{date}", font: marker, sizePt: 8, color: blackInk, align: "center", rotation: -6 }),
  ];
  return { version: 1, template: "retro-burn", front, back, disc, booklet: null, palette: pal(inp, [paper, silver, blackInk, "#6b4423", "#ece3c4"]) };
}

// ------------------------------------------------------------------ Polaroid

function polaroid(inp: TemplateInput): ArtProject {
  const p = pal(inp, ["#e9e2d4", "#c9b79c", "#5b4636", "#8aa29e", "#2b2d42"]);
  const bg = mix(p.find((c) => !isDark(c)) ?? "#e9e2d4", "#ffffff", 0.35);
  const ink = "#2b2b2b";
  const hero = heroSrc(inp);
  const hand: FontRef = { family: "Caveat", weight: 700 };
  const type: FontRef = { family: "Special Elite", weight: 400 };
  const frame = { x: 17, y: 9, w: 86, h: 102 };
  const deg = -3.5;
  const photoBox = { x: 23, y: 15, w: 74, h: 74 };
  const capBox = { x: 23, y: 94, w: 74, h: 10 };
  const front = emptyDoc("front", bg);
  front.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...FULL, intensity: 0.4, color: "#f2ede4", seed: 13 }),
    shapeLayer({ name: "Frame", shape: "rect", ...frame, rotation: deg, fill: "#fbfaf7", shadow: 1, radius: 0.6 }),
    hero
      ? imageLayer({ name: "Photo", ...rotateWith(frame, photoBox, deg), src: hero, filters: { ...NO_FILTERS, fade: 0.35, sunBleached: 0.45, grain: 0.25, vignette: 0.35 } })
      : shapeLayer({ name: "Photo", shape: "rect", ...rotateWith(frame, photoBox, deg), fill: "#2b2d42" }),
    textLayer({ name: "Caption", ...rotateWith(frame, capBox, deg), text: "{title}", font: hand, sizePt: 22, color: ink, align: "center" }),
    shapeLayer({ name: "Tape", shape: "tape", x: 44, y: 3, w: 32, h: 10, rotation: 4, fill: "#efe6c8", opacity: 0.75 }),
  ];
  const back = emptyDoc("back", bg);
  back.layers = [
    textureLayer({ name: "Paper", texture: "paper", ...BACK_FULL, intensity: 0.4, color: "#f2ede4", seed: 14 }),
    textLayer({ name: "Title", x: 15, y: 10, w: 121, text: "{title}", font: type, sizePt: 13, color: ink }),
    textLayer({ name: "Details", x: 15, y: 18.5, w: 121, text: "{date} — {tracks}, {duration}", font: type, sizePt: 7, color: "#6d6455" }),
    tracklistLayer({ x: 15, y: 27, w: 121, h: 82, font: type, sizePt: 8.5, color: ink, accent: "#6d6455", numbers: "padded", rowSpacing: 1.6 }),
    ...spines(type, ink, { uppercase: true, letterSpacing: 0.1, sizePt: 7.5 }),
  ];
  const disc = emptyDoc("disc", "#fbfaf7");
  disc.layers = [
    ...(hero ? [imageLayer({ name: "Photo", x: 0, y: 0, w: 120, h: 120, src: hero, filters: { ...NO_FILTERS, fade: 0.35, sunBleached: 0.45, grain: 0.2 } })] : []),
    shapeLayer({ name: "Caption band", shape: "rect", x: 0, y: 80, w: 120, h: 18, fill: "#fbfaf7", opacity: 0.92 }),
    textLayer({ name: "Caption", x: 25, y: 83, w: 70, text: "{title}", font: hand, sizePt: 18, color: ink, align: "center" }),
  ];
  return { version: 1, template: "polaroid", front, back, disc, booklet: null, palette: p };
}

export function buildTemplate(id: Exclude<TemplateId, "custom">, inp: TemplateInput): ArtProject {
  const art = { minimal, collage, handwritten, "retro-burn": retroBurn, polaroid }[id](inp);
  art.booklet = null;
  return art;
}

/** Liner-notes booklet (inside spread) styled after the current back cover. */
export function defaultBooklet(art: ArtProject): CanvasDoc {
  const doc = emptyDoc("booklet", art.back.background);
  const title = art.back.layers.find((l) => l.type === "text");
  const tl = art.back.layers.find((l) => l.type === "tracklist");
  const font: FontRef = title && title.type === "text" ? title.font : { family: "Inter", weight: 700 };
  const color = title && title.type === "text" ? title.color : "#111111";
  doc.layers = [
    textLayer({ id: uid(), name: "Heading", x: 10, y: 10, w: 100, text: "Liner notes", font, sizePt: 14, color }),
    textLayer({ name: "Notes", x: 10, y: 22, w: 100, text: "{notes}", font: { family: "Libre Baskerville", weight: 400 }, sizePt: 9, color, wrap: true, fit: false, lineHeight: 1.5 }),
    tracklistLayer({ x: 130, y: 12, w: 100, h: 96, color, accent: tl && tl.type === "tracklist" ? tl.accent : "#666666", layout: "stacked", sizePt: 8.5, font: tl && tl.type === "tracklist" ? tl.font : { family: "Inter", weight: 400 } }),
  ];
  return doc;
}
