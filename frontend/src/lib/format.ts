import type { SourceFile } from "./types";

export function fmtMs(ms: number, withHours = false): string {
  const neg = ms < 0;
  const s = Math.round(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const body = h || withHours ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
  return (neg ? "-" : "") + body;
}

export function fmtMsPrecise(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
}

export function fmtBytes(b: number): string {
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

/** "FLAC 24/96", "FLAC 16/44.1", "MP3 320", "AAC 256" (spec 5.1) */
export function qualityBadge(s: SourceFile): string {
  const fmt = s.format === "m4a" ? (s.lossless ? "ALAC" : "AAC") : s.format === "ogg" ? (s.codec?.includes("opus") ? "OPUS" : "OGG") : s.format.toUpperCase();
  if (s.lossless) {
    const khz = s.sampleRate / 1000;
    return `${fmt} ${s.bitDepth ?? 16}/${Number.isInteger(khz) ? khz : khz.toFixed(1)}`;
  }
  return s.bitrateKbps ? `${fmt} ${s.bitrateKbps}` : fmt;
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function trackTitle(t: { titleOverride: string | null }, s?: SourceFile): string {
  return t.titleOverride || s?.title || "Unknown title";
}

export function trackArtist(t: { artistOverride: string | null }, s?: SourceFile): string {
  return t.artistOverride || s?.artist || "Unknown artist";
}
