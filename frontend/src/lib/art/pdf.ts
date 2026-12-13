// Print-ready PDF export (spec 14): exact trim size + 3 mm bleed, trim marks,
// vector text (outlined from the bundled fonts), images at 300 DPI, and a "fit on Letter/A4"
// layout for home printing.
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  type PDFPage,
  appendBezierCurve,
  clip,
  clipEvenOdd,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endPath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setDashPattern,
  setFillingRgbColor,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
} from "pdf-lib";
import { hexToRgb } from "./color";
import { fontKey, fontUrl, resolveFace } from "./fonts";
import { preloadImages } from "./images";
import { OutlineFont } from "./outline";
import { type DrawOp, docOps, drawOps } from "./layout";
import type { Painter } from "./painter";
import type { PathCmd } from "./paths";
import { ellipsePath, linePath, rectPath } from "./paths";
import { PRINT_PX_PER_MM, PT_PER_MM, SHEETS, type SheetId } from "./specs";
import type { ArtContext, ArtProject, BlendMode, CanvasDoc, FontRef, ImageSrc, SurfaceKind } from "./types";

const fillEvenOdd = () => PDFOperator.of(PDFOperatorNames.FillEvenOdd);

function parseColor(c: string): { r: number; g: number; b: number; a: number } {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a = "1"] = m[1].split(",").map((s) => s.trim());
    return { r: +r / 255, g: +g / 255, b: +b / 255, a: +a };
  }
  const [r, g, b] = hexToRgb(c);
  return { r: r / 255, g: g / 255, b: b / 255, a: 1 };
}

const BM: Record<BlendMode, string> = { normal: "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay" };

class Fonts {
  private loaded = new Map<string, OutlineFont>();
  async ensure(refs: FontRef[]) {
    for (const ref of refs) {
      const key = fontKey(ref);
      if (this.loaded.has(key)) continue;
      const bytes = await fetch(fontUrl(resolveFace(ref).face.file)).then((r) => r.arrayBuffer());
      this.loaded.set(key, new OutlineFont(bytes));
    }
  }
  get(ref: FontRef): OutlineFont {
    return this.loaded.get(fontKey(ref))!;
  }
}

type Item = PDFOperator[] | Promise<PDFOperator[]>;

export class PdfPainter implements Painter {
  private items: Item[] = [];
  private state = { alpha: 1, blend: "normal" as BlendMode };
  private stack: { alpha: number; blend: BlendMode }[] = [];
  private gs = new Map<string, PDFName>();
  private imgN = 0;

  constructor(
    private pdf: PDFDocument,
    private page: PDFPage,
    private fonts: Fonts,
  ) {}

  private emit(...ops: PDFOperator[]) {
    this.items.push(ops);
  }

  private gsName(alpha: number, blend: BlendMode): PDFName {
    const key = `${alpha.toFixed(4)}|${blend}`;
    let n = this.gs.get(key);
    if (!n) {
      const dict = this.pdf.context.obj({
        Type: "ExtGState",
        ca: PDFNumber.of(alpha),
        CA: PDFNumber.of(alpha),
        BM: PDFName.of(BM[blend]),
      });
      n = this.page.node.newExtGState("GS", dict);
      this.gs.set(key, n);
    }
    return n;
  }

  private applyState() {
    this.emit(setGraphicsState(this.gsName(this.state.alpha, this.state.blend)));
  }

  private path(cmds: PathCmd[]): PDFOperator[] {
    return cmds.map((c) =>
      c[0] === "M" ? moveTo(c[1], c[2]) : c[0] === "L" ? lineTo(c[1], c[2]) : c[0] === "C" ? appendBezierCurve(c[1], c[2], c[3], c[4], c[5], c[6]) : closePath(),
    );
  }

  /** Run `body` with an extra alpha (rgba colours) */
  private withAlpha(a: number, body: () => void) {
    if (a >= 1) return body();
    this.emit(pushGraphicsState(), setGraphicsState(this.gsName(this.state.alpha * a, this.state.blend)));
    body();
    this.emit(popGraphicsState());
  }

  save() {
    this.stack.push({ ...this.state });
    this.emit(pushGraphicsState());
  }
  restore() {
    this.state = this.stack.pop() ?? { alpha: 1, blend: "normal" };
    this.emit(popGraphicsState());
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.emit(concatTransformationMatrix(a, b, c, d, e, f));
  }
  multiplyAlpha(a: number) {
    this.state.alpha *= a;
    this.applyState();
  }
  setBlend(mode: BlendMode) {
    this.state.blend = mode;
    this.applyState();
  }
  clip(cmds: PathCmd[], evenOdd = false) {
    this.emit(...this.path(cmds), evenOdd ? clipEvenOdd() : clip(), endPath());
  }
  fill(cmds: PathCmd[], color: string, evenOdd = false) {
    const c = parseColor(color);
    this.withAlpha(c.a, () => this.emit(setFillingRgbColor(c.r, c.g, c.b), ...this.path(cmds), evenOdd ? fillEvenOdd() : fill()));
  }
  stroke(cmds: PathCmd[], color: string, width: number, dash?: number[]) {
    const c = parseColor(color);
    this.withAlpha(c.a, () =>
      this.emit(setStrokingRgbColor(c.r, c.g, c.b), setLineWidth(width), setDashPattern(dash ?? [], 0), ...this.path(cmds), stroke()),
    );
  }
  text(str: string, x: number, y: number, ref: FontRef, sizeMm: number, color: string) {
    if (!str.trim()) return;
    this.fill(this.fonts.get(ref).path(str, x, y, sizeMm), color);
  }
  image(src: CanvasImageSource, x: number, y: number, w: number, h: number, hasAlpha: boolean) {
    const canvas = src as HTMLCanvasElement;
    const n = ++this.imgN;
    const job = (async () => {
      const blob: Blob = await new Promise((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error("toBlob failed"))), hasAlpha ? "image/png" : "image/jpeg", 0.93),
      );
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const img = hasAlpha ? await this.pdf.embedPng(bytes) : await this.pdf.embedJpg(bytes);
      const name = this.page.node.newXObject(`Im${n}`, img.ref);
      return [pushGraphicsState(), concatTransformationMatrix(w, 0, 0, -h, x, y + h), drawObject(name), popGraphicsState()];
    })();
    this.items.push(job);
  }
  rasterPxPerMm() {
    return PRINT_PX_PER_MM;
  }
  async finish() {
    const ops = (await Promise.all(this.items)).flat();
    // outlined text makes long operator lists: push in chunks to stay under the argument limit
    for (let i = 0; i < ops.length; i += 4000) this.page.pushOperators(...ops.slice(i, i + 4000));
  }
}

// ------------------------------------------------------------------ helpers

function collectFonts(ops: DrawOp[], out = new Map<string, FontRef>()): FontRef[] {
  for (const op of ops) {
    if (op.k === "text") out.set(fontKey(op.font), op.font);
    else if (op.k === "group") collectFonts(op.children, out);
  }
  return [...out.values()];
}

export function collectImages(art: ArtProject): ImageSrc[] {
  const out: ImageSrc[] = [];
  for (const d of [art.front, art.back, art.disc, art.booklet]) {
    d?.layers.forEach((l) => l.type === "image" && l.src && out.push(l.src));
  }
  return out;
}

/** Draw ops on a page whose (0,0) is at (oxMm, oyMm) from the page's top-left. */
async function paint(pdf: PDFDocument, page: PDFPage, fonts: Fonts, ops: DrawOp[], oxMm: number, oyMm: number) {
  await fonts.ensure(collectFonts(ops));
  const p = new PdfPainter(pdf, page, fonts);
  const k = PT_PER_MM;
  p.save();
  p.transform(k, 0, 0, -k, oxMm * k, page.getHeight() - oyMm * k);
  drawOps(p, ops);
  p.restore();
  await p.finish();
}

const MARK = { offset: 1.5, length: 5, width: 0.1 };

function trimMarks(doc: { widthMm: number; heightMm: number; bleedMm: number }, folds: number[] = []): DrawOp[] {
  const ops: DrawOp[] = [];
  const { widthMm: W, heightMm: H } = doc;
  const o = doc.bleedMm + MARK.offset;
  const L = MARK.length;
  const s = (x1: number, y1: number, x2: number, y2: number, dash?: number[]) =>
    ops.push({ k: "stroke", path: linePath(x1, y1, x2, y2), color: "#000000", width: MARK.width, dash });
  for (const x of [0, W]) {
    s(x, -o, x, -o - L);
    s(x, H + o, x, H + o + L);
  }
  for (const y of [0, H]) {
    s(-o, y, -o - L, y);
    s(W + o, y, W + o + L, y);
  }
  for (const x of folds) {
    s(x, -o, x, -o - L, [0.8, 0.6]);
    s(x, H + o, x, H + o + L, [0.8, 0.6]);
  }
  return ops;
}

function discGuides(doc: CanvasDoc): DrawOp[] {
  const c = doc.widthMm / 2;
  return [
    { k: "stroke", path: ellipsePath(c, c, 60, 60), color: "#999999", width: 0.1, dash: [1, 1] },
    { k: "stroke", path: ellipsePath(c, c, 7.5, 7.5), color: "#999999", width: 0.1, dash: [1, 1] },
    { k: "stroke", path: linePath(c - 3, c, c + 3, c), color: "#999999", width: 0.1 },
    { k: "stroke", path: linePath(c, c - 3, c, c + 3), color: "#999999", width: 0.1 },
  ];
}

function label(text: string, x: number, y: number, size = 2.4): DrawOp {
  return { k: "text", text, x, y, size, color: "#777777", font: { family: "Inter", weight: 400 } };
}

function foldsFor(doc: CanvasDoc): number[] {
  if (doc.kind === "back") return [doc.spineMm ?? 6.5, doc.widthMm - (doc.spineMm ?? 6.5)];
  if (doc.kind === "booklet") return [doc.widthMm / 2];
  return [];
}

/** The outside of a folded booklet: back page on the left, front cover on the right. */
function bookletOutsideOps(art: ArtProject, ctx: ArtContext): DrawOp[] {
  const f = art.front;
  const b = f.bleedMm;
  const front = docOps(f, ctx, { mode: "print" });
  return [
    { k: "fill", path: rectPath(-b, -b, 120 + b, 120 + 2 * b), color: f.background },
    { k: "group", m: [1, 0, 0, 1, 120, 0], clip: rectPath(0, -b, 120 + b, 120 + 2 * b), children: front },
  ];
}

// ------------------------------------------------------------------ export

export interface PdfOptions {
  surfaces: SurfaceKind[];
  layout: "pieces" | SheetId;
  marks: boolean;
  testPage: boolean;
}

interface Piece {
  name: string;
  w: number; // trim size
  h: number;
  bleed: number;
  ops: DrawOp[];
  guides: DrawOp[];
}

function pieces(art: ArtProject, ctx: ArtContext, opts: PdfOptions): Piece[] {
  const out: Piece[] = [];
  const want = new Set(opts.surfaces);
  const booklet = want.has("booklet") && art.booklet;
  const mk = (doc: CanvasDoc, name: string): Piece => ({
    name, w: doc.widthMm, h: doc.heightMm, bleed: doc.bleedMm,
    ops: docOps(doc, ctx, { mode: "print" }),
    guides: doc.kind === "disc" ? discGuides(doc) : opts.marks ? trimMarks(doc, foldsFor(doc)) : [],
  });
  if (want.has("front") && !booklet) out.push(mk(art.front, "Front cover"));
  if (booklet) {
    const outside = { widthMm: 240, heightMm: 120, bleedMm: art.front.bleedMm };
    out.push({ name: "Booklet outside", w: 240, h: 120, bleed: outside.bleedMm, ops: bookletOutsideOps(art, ctx), guides: opts.marks ? trimMarks(outside, [120]) : [] });
    out.push(mk(art.booklet!, "Booklet inside"));
  }
  if (want.has("back")) out.push(mk(art.back, "Back tray card"));
  if (want.has("disc")) out.push(mk(art.disc, "Disc face"));
  return out;
}

export async function exportPdf(art: ArtProject, ctx: ArtContext, opts: PdfOptions): Promise<Uint8Array> {
  await preloadImages(collectImages(art));
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${ctx.title} - print`);
  pdf.setCreator("Spindle");
  pdf.setProducer("Spindle (pdf-lib)");
  const fonts = new Fonts();
  const k = PT_PER_MM;
  const ps = pieces(art, ctx, opts);
  const margin = opts.marks ? 10 : 0;

  if (opts.layout === "pieces") {
    for (const p of ps) {
      const pw = p.w + 2 * p.bleed + 2 * margin;
      const ph = p.h + 2 * p.bleed + 2 * margin;
      const page = pdf.addPage([pw * k, ph * k]);
      const ox = margin + p.bleed;
      const oy = margin + p.bleed;
      page.setBleedBox((ox - p.bleed) * k, (ph - oy - p.h - p.bleed) * k, (p.w + 2 * p.bleed) * k, (p.h + 2 * p.bleed) * k);
      page.setTrimBox(ox * k, (ph - oy - p.h) * k, p.w * k, p.h * k);
      await paint(pdf, page, fonts, [...p.ops, ...p.guides], ox, oy);
    }
  } else {
    const sheet = SHEETS[opts.layout];
    // Greedy shelf packing: pieces in order, rotated pages when a piece is wider than the sheet.
    let page: PDFPage | null = null;
    let cursorY = 0;
    let sheetW: number = sheet.widthMm;
    let sheetH: number = sheet.heightMm;
    const gap = opts.marks ? 2 * (MARK.offset + MARK.length) + 2 : 6;
    for (const p of ps) {
      const bw = p.w + 2 * p.bleed;
      const bh = p.h + 2 * p.bleed;
      const landscape = bw > sheet.widthMm - 12;
      const needW = landscape ? sheet.heightMm : sheet.widthMm;
      const needH = landscape ? sheet.widthMm : sheet.heightMm;
      if (!page || needW !== sheetW || cursorY + bh + gap / 2 > sheetH - 8) {
        sheetW = needW;
        sheetH = needH;
        page = pdf.addPage([sheetW * k, sheetH * k]);
        cursorY = 8 + gap / 2;
        await paint(pdf, page, fonts, [label(`${ctx.title} - print at 100% (Actual size). Cut along the marks.`, 8, 6)], 0, 0);
      }
      const ox = (sheetW - bw) / 2 + p.bleed;
      const oy = cursorY + p.bleed;
      await paint(pdf, page, fonts, [...p.ops, ...p.guides, label(p.name, -p.bleed, p.h + p.bleed + (opts.marks ? 9 : 3.5))], ox, oy);
      cursorY += bh + gap + 2;
    }
  }
  if (opts.testPage) await testPage(pdf, fonts, opts.layout === "pieces" ? "letter" : opts.layout);
  return pdf.save();
}

/** A page with a ruler and squares to check the printer isn't scaling (spec 19). */
async function testPage(pdf: PDFDocument, fonts: Fonts, sheetId: SheetId) {
  const sheet = SHEETS[sheetId];
  const page = pdf.addPage([sheet.widthMm * PT_PER_MM, sheet.heightMm * PT_PER_MM]);
  const ops: DrawOp[] = [];
  const font: FontRef = { family: "Inter", weight: 700 };
  const reg: FontRef = { family: "Inter", weight: 400 };
  ops.push({ k: "text", text: "Spindle print test", x: 20, y: 25, font, size: 6, color: "#111111" });
  ops.push({ k: "text", text: "Print with scaling OFF (\"Actual size\" / 100%). The ruler must measure exactly 150 mm,", x: 20, y: 34, font: reg, size: 3.2, color: "#333333" });
  ops.push({ k: "text", text: "and the front cover square exactly 120 mm, or the cover will not fit the case.", x: 20, y: 39, font: reg, size: 3.2, color: "#333333" });
  const rx = 20;
  const ry = 55;
  ops.push({ k: "stroke", path: linePath(rx, ry, rx + 150, ry), color: "#000000", width: 0.2 });
  for (let i = 0; i <= 150; i++) {
    const len = i % 10 === 0 ? 6 : i % 5 === 0 ? 4 : 2.2;
    ops.push({ k: "stroke", path: linePath(rx + i, ry, rx + i, ry + len), color: "#000000", width: 0.12 });
    if (i % 10 === 0) ops.push({ k: "text", text: String(i / 10), x: rx + i - (i >= 100 ? 1.4 : 0.7), y: ry + 10, font: reg, size: 2.6, color: "#000000" });
  }
  ops.push({ k: "text", text: "cm", x: rx + 153, y: ry + 4, font: reg, size: 2.6, color: "#000000" });
  const sx = (sheet.widthMm - 120) / 2;
  const sy = 80;
  ops.push({ k: "stroke", path: rectPath(sx, sy, 120, 120), color: "#000000", width: 0.2 });
  ops.push({ k: "stroke", path: rectPath(sx + 3, sy + 3, 114, 114), color: "#999999", width: 0.1, dash: [1, 1] });
  ops.push({ k: "text", text: "120 x 120 mm (front cover trim)", x: sx + 4, y: sy + 9, font: reg, size: 3, color: "#333333" });
  ops.push({ k: "text", text: "dashed: 3 mm safe margin", x: sx + 4, y: sy + 14, font: reg, size: 2.6, color: "#777777" });
  ops.push({ k: "stroke", path: rectPath(sx + 10, sy + 50, 100, 50), color: "#000000", width: 0.15 });
  ops.push({ k: "text", text: "100 x 50 mm", x: sx + 12, y: sy + 56, font: reg, size: 3, color: "#333333" });
  await paint(pdf, page, fonts, ops, 0, 0);
}
