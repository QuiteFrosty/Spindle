// Print specifications (spec section 14). Measure your own cases before a batch.

export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;
export const PRINT_DPI = 300;
export const PRINT_PX_PER_MM = PRINT_DPI / 25.4;
export const SAFE_MM = 3; // keep text this far inside the trim line
export const MIN_READABLE_PT = 6;
export const MIN_DPI = 200;

export const SPEC = {
  front: { widthMm: 120, heightMm: 120, bleedMm: 3 },
  booklet: { widthMm: 240, heightMm: 120, bleedMm: 3 },
  back: { widthMm: 151, heightMm: 118, bleedMm: 3, spineMm: 6.5 },
  disc: { widthMm: 120, heightMm: 120, bleedMm: 0, discOuterMm: 118, discInnerMm: 41, holeMm: 15 },
} as const;

export const CASE = { widthMm: 142, heightMm: 125, depthMm: 10.4 };

export const SHEETS = {
  letter: { widthMm: 215.9, heightMm: 279.4, label: "US Letter" },
  a4: { widthMm: 210, heightMm: 297, label: "A4" },
} as const;
export type SheetId = keyof typeof SHEETS;

export const ptToMm = (pt: number) => pt * MM_PER_PT;
export const mmToPt = (mm: number) => mm * PT_PER_MM;
