// Vector paths in millimetres, drawn the same way on screen and in the PDF.
export type PathCmd =
  | ["M", number, number]
  | ["L", number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

const K = 0.5522847498; // circle-to-bezier constant

export function rectPath(x: number, y: number, w: number, h: number, r = 0): PathCmd[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r <= 0.001) return [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
  const k = r * K;
  return [
    ["M", x + r, y],
    ["L", x + w - r, y],
    ["C", x + w - r + k, y, x + w, y + r - k, x + w, y + r],
    ["L", x + w, y + h - r],
    ["C", x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h],
    ["L", x + r, y + h],
    ["C", x + r - k, y + h, x, y + h - r + k, x, y + h - r],
    ["L", x, y + r],
    ["C", x, y + r - k, x + r - k, y, x + r, y],
    ["Z"],
  ];
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathCmd[] {
  const kx = rx * K;
  const ky = ry * K;
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ["C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ["C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ["C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ["Z"],
  ];
}

/** Two concentric circles; fill with even-odd to get a ring. */
export function ringPath(cx: number, cy: number, outer: number, inner: number): PathCmd[] {
  return [...ellipsePath(cx, cy, outer, outer), ...ellipsePath(cx, cy, inner, inner)];
}

/** A strip of tape with torn, zig-zag ends. */
export function tapePath(x: number, y: number, w: number, h: number, seed = 1): PathCmd[] {
  const rnd = mulberry32(seed);
  const teeth = Math.max(4, Math.round(h / 2.2));
  const depth = Math.min(1.6, w * 0.08);
  const cmds: PathCmd[] = [["M", x + depth * rnd(), y]];
  cmds.push(["L", x + w - depth * rnd(), y]);
  for (let i = 1; i <= teeth; i++) cmds.push(["L", x + w - (i % 2 ? depth : 0) - depth * 0.4 * rnd(), y + (h * i) / teeth]);
  cmds.push(["L", x + depth * rnd(), y + h]);
  for (let i = teeth - 1; i >= 0; i--) cmds.push(["L", x + (i % 2 ? depth : 0) + depth * 0.4 * rnd(), y + (h * i) / teeth]);
  cmds.push(["Z"]);
  return cmds;
}

export function linePath(x1: number, y1: number, x2: number, y2: number): PathCmd[] {
  return [["M", x1, y1], ["L", x2, y2]];
}

export function toPath2D(cmds: PathCmd[]): Path2D {
  const p = new Path2D();
  for (const c of cmds) {
    if (c[0] === "M") p.moveTo(c[1], c[2]);
    else if (c[0] === "L") p.lineTo(c[1], c[2]);
    else if (c[0] === "C") p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else p.closePath();
  }
  return p;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
