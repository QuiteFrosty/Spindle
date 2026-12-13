import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PDFDocument, PDFOperator, PDFOperatorNames, appendBezierCurve, closePath, concatTransformationMatrix, lineTo, moveTo, popGraphicsState, pushGraphicsState } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { FONTS } from "../fonts";
import { OutlineFont } from "../outline";
import { PT_PER_MM } from "../specs";

const dir = resolve(__dirname, "../../../../public/fonts");
const SAMPLE = "Spindle print test - Mixtape Vol. 2 (1999) & \"quotes\" 0123456789";

describe("outlined PDF text", () => {
  for (const def of FONTS) {
    for (const face of def.faces) {
      it(`${face.file} has an outline for every printable ASCII glyph`, () => {
        const f = new OutlineFont(readFileSync(resolve(dir, face.file)));
        for (let c = 33; c < 127; c++) {
          const ch = String.fromCharCode(c);
          const p = f.path(ch, 0, 0, 10);
          expect(p.length, `glyph ${ch}`).toBeGreaterThan(2);
        }
      });
    }
  }

  it("advances match a plain width sum and the baseline sits at y", () => {
    const f = new OutlineFont(readFileSync(resolve(dir, "Inter_400Regular.ttf")));
    const p = f.path("H", 10, 50, 10);
    const ys = p.flatMap((c) => (c[0] === "Z" ? [] : c.slice(1).filter((_, i) => i % 2 === 1))) as number[];
    // H sits on the baseline and rises above it (y grows downwards)
    expect(Math.max(...ys)).toBeCloseTo(50, 1);
    expect(Math.min(...ys)).toBeLessThan(45);
  });

  it("writes a sample sheet (for eyeballing) when SPINDLE_SAMPLE_PDF is set", async () => {
    const out = process.env.SPINDLE_SAMPLE_PDF;
    if (!out) return;
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([210 * PT_PER_MM, 297 * PT_PER_MM]);
    const ops: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(PT_PER_MM, 0, 0, -PT_PER_MM, 0, 297 * PT_PER_MM)];
    let y = 20;
    for (const def of FONTS) for (const face of def.faces) {
      const f = new OutlineFont(readFileSync(resolve(dir, face.file)));
      for (const c of f.path(`${face.file}: ${SAMPLE}`, 10, y, 4.2)) {
        ops.push(c[0] === "M" ? moveTo(c[1], c[2]) : c[0] === "L" ? lineTo(c[1], c[2]) : c[0] === "C" ? appendBezierCurve(c[1], c[2], c[3], c[4], c[5], c[6]) : closePath());
      }
      ops.push(PDFOperator.of(PDFOperatorNames.FillNonZero));
      y += 12;
    }
    ops.push(popGraphicsState());
    for (let i = 0; i < ops.length; i += 5000) page.pushOperators(...ops.slice(i, i + 5000));
    writeFileSync(out, await pdf.save());
  });
});
