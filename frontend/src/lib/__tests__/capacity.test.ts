// Mirrors backend/tests/test_units.py: the meter in the browser must agree with
// what the backend accepts for burning.
import { describe, expect, it } from "vitest";
import { computeCapacity } from "../capacity";
import type { DiscTrack, SourceFile } from "../types";

const src = (id: string, durationMs: number, extra: Partial<SourceFile> = {}) =>
  ({ id, durationMs, format: "flac", codec: "flac", sizeBytes: 10_000_000, bitrateKbps: 900, ...extra }) as SourceFile;
const trk = (id: string, sourceId: string, p: Partial<DiscTrack> = {}): DiscTrack => ({
  id, sourceId, titleOverride: null, artistOverride: null, trimStartMs: 0, trimEndMs: 0, fadeInMs: 0, fadeOutMs: 0, gapBeforeMs: 2000, gainDb: null, ...p,
});

describe("capacity", () => {
  const sources = { a: src("a", 240_000), b: src("b", 180_000), c: src("c", 3_000) };

  it("counts the fixed 2 s first pregap, gaps and trims", () => {
    const cap = computeCapacity(
      { mode: "audio", discCapacity: 80, mp3Bitrate: 320, continuousMix: false, tracks: [trk("1", "a", { trimEndMs: 10_000 }), trk("2", "b", { gapBeforeMs: 500 })] },
      sources,
    );
    expect(cap.usedMs).toBe(2000 + 230_000 + 500 + 180_000);
    expect(cap.limitMs).toBe(80 * 60_000 - 3000);
    expect(cap.fits).toBe(true);
  });

  it("continuous mix removes every gap except the mandatory first pregap", () => {
    const cap = computeCapacity({ mode: "audio", discCapacity: 74, mp3Bitrate: 320, continuousMix: true, tracks: [trk("1", "a"), trk("2", "b")] }, sources);
    expect(cap.usedMs).toBe(2000 + 240_000 + 180_000);
  });

  it("refuses tracks under 4 seconds and overlong playlists", () => {
    const short = computeCapacity({ mode: "audio", discCapacity: 80, mp3Bitrate: 320, continuousMix: false, tracks: [trk("1", "c")] }, sources);
    expect(short.fits).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => trk(String(i), "a"));
    const long = computeCapacity({ mode: "audio", discCapacity: 80, mp3Bitrate: 320, continuousMix: false, tracks: many }, sources);
    expect(long.fits).toBe(false);
  });

  it("MP3 discs copy MP3 sources and estimate the rest from the bitrate", () => {
    const s = { m: src("m", 200_000, { format: "mp3", codec: "mpeg", sizeBytes: 5_000_000 }), f: src("f", 200_000) };
    const cap = computeCapacity({ mode: "mp3", discCapacity: 80, mp3Bitrate: 256, continuousMix: false, tracks: [trk("1", "m"), trk("2", "f")] }, s);
    expect(cap.perTrack[1].bytes).toBe(Math.floor((256_000 / 8) * 200));
    expect(cap.usedBytes).toBe(Math.floor((cap.perTrack[0].bytes + cap.perTrack[1].bytes) * 1.02));
  });
});
