// Procedural overlays (spec 13): paper grain, scratches, coffee ring, halftone,
// light leaks. Seeded, so the same texture prints the same every time.
import { hexToRgb } from "./color";
import { newCanvas } from "./filters";
import { mulberry32 } from "./paths";
import type { TextureKind } from "./types";

export const TEXTURES: { id: TextureKind; label: string; blend: "multiply" | "screen" | "overlay" | "normal" }[] = [
  { id: "grain", label: "Film grain", blend: "overlay" },
  { id: "paper", label: "Paper", blend: "multiply" },
  { id: "scratches", label: "Scratches", blend: "screen" },
  { id: "dust", label: "Dust", blend: "normal" },
  { id: "coffee-ring", label: "Coffee ring", blend: "multiply" },
  { id: "light-leak", label: "Light leak", blend: "screen" },
  { id: "halftone", label: "Halftone dots", blend: "multiply" },
];

export function renderTexture(
  kind: TextureKind,
  pw: number,
  ph: number,
  pxPerMm: number,
  intensity: number,
  color: string,
  seed: number,
): HTMLCanvasElement {
  const c = newCanvas(pw, ph);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const rnd = mulberry32(seed);
  const [cr, cg, cb] = hexToRgb(color);
  const k = Math.max(0, Math.min(1, intensity));
  const mm = pxPerMm;
  switch (kind) {
    case "grain": {
      const id = g.createImageData(c.width, c.height);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = 128 + (rnd() + rnd() - 1) * 160;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255 * k;
      }
      g.putImageData(id, 0, 0);
      break;
    }
    case "paper": {
      // soft blotches (value noise) + fibres
      const cells = 14;
      const small = newCanvas(cells, Math.max(2, Math.round((cells * ph) / pw)));
      const sg = small.getContext("2d")!;
      const sid = sg.createImageData(small.width, small.height);
      for (let i = 0; i < sid.data.length; i += 4) {
        const v = 255 - rnd() * 40 * k;
        sid.data[i] = v * (cr / 255);
        sid.data[i + 1] = v * (cg / 255);
        sid.data[i + 2] = v * (cb / 255);
        sid.data[i + 3] = 255;
      }
      sg.putImageData(sid, 0, 0);
      g.imageSmoothingEnabled = true;
      g.drawImage(small, 0, 0, c.width, c.height);
      const fibres = Math.round((pw * ph) / (mm * mm * 6));
      g.lineWidth = Math.max(0.5, 0.06 * mm);
      for (let i = 0; i < fibres; i++) {
        const x = rnd() * pw;
        const y = rnd() * ph;
        const len = (0.6 + rnd() * 2.4) * mm;
        const a = rnd() * Math.PI;
        g.strokeStyle = `rgba(90,80,60,${0.05 + 0.12 * k * rnd()})`;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + rnd() * mm * 0.3, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
        g.stroke();
      }
      const id = g.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < id.data.length; i += 4) {
        const n = (rnd() - 0.5) * 18 * k;
        id.data[i] += n;
        id.data[i + 1] += n;
        id.data[i + 2] += n;
      }
      g.putImageData(id, 0, 0);
      break;
    }
    case "scratches": {
      const n = Math.round(10 + 50 * k);
      for (let i = 0; i < n; i++) {
        const x = rnd() * pw;
        const y = rnd() * ph;
        const len = (5 + rnd() * 50) * mm;
        const a = rnd() * Math.PI * 2;
        g.strokeStyle = `rgba(255,255,255,${0.15 + 0.55 * rnd() * k})`;
        g.lineWidth = Math.max(0.5, (0.04 + rnd() * 0.1) * mm);
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(
          x + Math.cos(a) * len * 0.3 + (rnd() - 0.5) * 6 * mm, y + Math.sin(a) * len * 0.3,
          x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7 + (rnd() - 0.5) * 6 * mm,
          x + Math.cos(a) * len, y + Math.sin(a) * len,
        );
        g.stroke();
      }
      break;
    }
    case "dust": {
      const n = Math.round(((pw * ph) / (mm * mm)) * 0.04 * (0.3 + k));
      for (let i = 0; i < n; i++) {
        const r = (0.05 + rnd() ** 3 * 0.5) * mm;
        g.fillStyle = rnd() > 0.4 ? `rgba(20,16,12,${0.25 + 0.5 * rnd() * k})` : `rgba(255,255,255,${0.3 + 0.5 * rnd() * k})`;
        g.beginPath();
        g.ellipse(rnd() * pw, rnd() * ph, r, r * (0.4 + rnd() * 0.6), rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "coffee-ring": {
      const cx = pw * (0.55 + (rnd() - 0.5) * 0.3);
      const cy = ph * (0.45 + (rnd() - 0.5) * 0.3);
      const R = Math.min(pw, ph) * (0.28 + rnd() * 0.08);
      // faint stain inside
      const grad = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},${0.03 * k})`);
      grad.addColorStop(0.85, `rgba(${cr},${cg},${cb},${0.1 * k})`);
      grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.fill();
      // the ring itself: many slightly wobbly strokes, darker at the drying edge
      const rings = 26;
      for (let i = 0; i < rings; i++) {
        const rr = R * (0.965 + rnd() * 0.045);
        const start = rnd() * Math.PI * 2;
        const sweep = Math.PI * (1.2 + rnd() * 0.8);
        g.strokeStyle = `rgba(${cr},${cg},${cb},${(0.05 + rnd() * 0.18) * k})`;
        g.lineWidth = (0.15 + rnd() * 0.7) * mm;
        g.beginPath();
        const steps = 60;
        for (let s = 0; s <= steps; s++) {
          const a = start + (sweep * s) / steps;
          const wob = rr + Math.sin(a * 3 + i) * 0.35 * mm;
          const px = cx + Math.cos(a) * wob;
          const py = cy + Math.sin(a) * wob;
          if (s === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.stroke();
      }
      // a drip
      g.fillStyle = `rgba(${cr},${cg},${cb},${0.14 * k})`;
      const da = rnd() * Math.PI * 2;
      g.beginPath();
      g.arc(cx + Math.cos(da) * R * 1.12, cy + Math.sin(da) * R * 1.12, R * 0.05, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "light-leak": {
      const spots = 2 + Math.floor(rnd() * 2);
      for (let i = 0; i < spots; i++) {
        const edge = rnd() < 0.5;
        const x = edge ? (rnd() < 0.5 ? 0 : pw) : rnd() * pw;
        const y = edge ? rnd() * ph : rnd() < 0.5 ? 0 : ph;
        const R = Math.max(pw, ph) * (0.35 + rnd() * 0.4);
        const grad = g.createRadialGradient(x, y, 0, x, y, R);
        const warm = i % 2 ? [255, 90, 40] : [cr, cg, cb];
        grad.addColorStop(0, `rgba(${warm[0]},${warm[1]},${warm[2]},${0.85 * k})`);
        grad.addColorStop(0.5, `rgba(${warm[0]},${warm[1]},${warm[2]},${0.3 * k})`);
        grad.addColorStop(1, `rgba(${warm[0]},${warm[1]},${warm[2]},0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, pw, ph);
      }
      break;
    }
    case "halftone": {
      const cell = 1.6 * mm;
      g.fillStyle = color;
      for (let y = 0; y < ph + cell; y += cell) {
        for (let x = 0; x < pw + cell; x += cell) {
          const t = (x / pw) * 0.7 + (y / ph) * 0.3;
          const r = (cell / 2) * k * (0.25 + 0.75 * t);
          g.beginPath();
          g.arc(x + ((y / cell) % 2 ? cell / 2 : 0), y, r, 0, Math.PI * 2);
          g.fill();
        }
      }
      break;
    }
  }
  return c;
}
