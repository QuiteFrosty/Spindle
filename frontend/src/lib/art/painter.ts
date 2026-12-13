// One small drawing API with two implementations: CanvasPainter (screen, PNG,
// 3D textures) and PdfPainter (print). Layers are turned into DrawOps once and
// both painters draw the same ops, so the PDF matches the editor.
import { cssFont } from "./fonts";
import type { PathCmd } from "./paths";
import { toPath2D } from "./paths";
import type { BlendMode, FontRef } from "./types";

export interface Painter {
  save(): void;
  restore(): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  multiplyAlpha(a: number): void;
  setBlend(mode: BlendMode): void;
  clip(path: PathCmd[], evenOdd?: boolean): void;
  fill(path: PathCmd[], color: string, evenOdd?: boolean): void;
  stroke(path: PathCmd[], color: string, width: number, dash?: number[]): void;
  text(str: string, x: number, y: number, font: FontRef, sizeMm: number, color: string): void;
  image(src: CanvasImageSource, x: number, y: number, w: number, h: number, hasAlpha: boolean): void;
  /** pixels per mm that rasters should be rendered at for this painter */
  rasterPxPerMm(): number;
}

const BLEND_CSS: Record<BlendMode, GlobalCompositeOperation> = {
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
};

export class CanvasPainter implements Painter {
  constructor(
    public ctx: CanvasRenderingContext2D,
    private maxPxPerMm = 24,
  ) {
    (ctx as CanvasRenderingContext2D & { fontKerning: string }).fontKerning = "none";
    ctx.textBaseline = "alphabetic";
  }
  save() {
    this.ctx.save();
  }
  restore() {
    this.ctx.restore();
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.ctx.transform(a, b, c, d, e, f);
  }
  multiplyAlpha(a: number) {
    this.ctx.globalAlpha *= a;
  }
  setBlend(mode: BlendMode) {
    this.ctx.globalCompositeOperation = BLEND_CSS[mode] ?? "source-over";
  }
  clip(path: PathCmd[], evenOdd = false) {
    this.ctx.clip(toPath2D(path), evenOdd ? "evenodd" : "nonzero");
  }
  fill(path: PathCmd[], color: string, evenOdd = false) {
    this.ctx.fillStyle = color;
    this.ctx.fill(toPath2D(path), evenOdd ? "evenodd" : "nonzero");
  }
  stroke(path: PathCmd[], color: string, width: number, dash?: number[]) {
    const c = this.ctx;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash ?? []);
    c.lineCap = "butt";
    c.stroke(toPath2D(path));
    c.setLineDash([]);
  }
  text(str: string, x: number, y: number, font: FontRef, sizeMm: number, color: string) {
    // Draw at 100x size inside a 1/100 scale: avoids tiny-font-size quirks in browsers.
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.scale(0.01, 0.01);
    c.font = cssFont(font, sizeMm * 100);
    c.fillStyle = color;
    c.fillText(str, 0, 0);
    c.restore();
  }
  image(src: CanvasImageSource, x: number, y: number, w: number, h: number) {
    this.ctx.imageSmoothingQuality = "high";
    this.ctx.drawImage(src, x, y, w, h);
  }
  rasterPxPerMm() {
    const m = this.ctx.getTransform();
    const s = Math.sqrt(m.a * m.a + m.b * m.b);
    // quantise so zooming doesn't re-render rasters for every tiny change
    const q = Math.pow(1.5, Math.ceil(Math.log(Math.max(0.5, s)) / Math.log(1.5)));
    return Math.min(this.maxPxPerMm, q);
  }
}
