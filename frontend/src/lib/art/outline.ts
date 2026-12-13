// Text as vector outlines for the PDF. Embedding TrueType fonts through pdf-lib
// loses glyphs for some of the bundled faces (Inter when subset, Caveat even
// when not), so the print file draws each glyph's outline straight from the
// same TTF the editor uses. Outlined text also prints identically on any RIP.
import fontkit from "@pdf-lib/fontkit";
import type { PathCmd } from "./paths";

type FkFont = ReturnType<typeof fontkit.create>;
interface FkCommand {
  command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
  args: number[];
}

export class OutlineFont {
  private glyphs = new Map<number, FkCommand[]>();
  private font: FkFont;
  constructor(bytes: ArrayBuffer | Uint8Array) {
    this.font = fontkit.create(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  }

  private commands(id: number): FkCommand[] {
    let c = this.glyphs.get(id);
    if (!c) {
      const g = this.font.getGlyph(id);
      c = ((g.path as unknown as { commands: FkCommand[] }).commands ?? []).map((k) => ({ command: k.command, args: [...k.args] }));
      this.glyphs.set(id, c);
    }
    return c;
  }

  /** Outline of `text` with its alphabetic baseline at (x, y), y pointing down, size in mm. */
  path(text: string, x: number, y: number, sizeMm: number): PathCmd[] {
    // The editor draws with font-kerning: none, so leave kerning off here too.
    const run = this.font.layout(text, { kern: false } as unknown as Parameters<FkFont["layout"]>[1]);
    const s = sizeMm / this.font.unitsPerEm;
    const out: PathCmd[] = [];
    let pen = 0;
    run.glyphs.forEach((g, i) => {
      const pos = run.positions[i];
      const ox = x + (pen + pos.xOffset) * s;
      const oy = y - pos.yOffset * s;
      const X = (u: number) => ox + u * s;
      const Y = (v: number) => oy - v * s;
      let cx = 0;
      let cy = 0;
      for (const { command, args: a } of this.commands(g.id)) {
        switch (command) {
          case "moveTo":
            out.push(["M", X(a[0]), Y(a[1])]);
            [cx, cy] = [a[0], a[1]];
            break;
          case "lineTo":
            out.push(["L", X(a[0]), Y(a[1])]);
            [cx, cy] = [a[0], a[1]];
            break;
          case "quadraticCurveTo": {
            // raise to a cubic: c1 = p0 + 2/3 (q - p0), c2 = p + 2/3 (q - p)
            const [qx, qy, px, py] = a;
            out.push(["C", X(cx + (2 / 3) * (qx - cx)), Y(cy + (2 / 3) * (qy - cy)), X(px + (2 / 3) * (qx - px)), Y(py + (2 / 3) * (qy - py)), X(px), Y(py)]);
            [cx, cy] = [px, py];
            break;
          }
          case "bezierCurveTo":
            out.push(["C", X(a[0]), Y(a[1]), X(a[2]), Y(a[3]), X(a[4]), Y(a[5])]);
            [cx, cy] = [a[4], a[5]];
            break;
          case "closePath":
            out.push(["Z"]);
            break;
        }
      }
      pen += pos.xAdvance;
    });
    return out;
  }
}
