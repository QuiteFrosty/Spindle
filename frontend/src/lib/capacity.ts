// Same rules as backend/spindle/audio/capacity.py, run in the browser so the
// meter moves the instant you drag a track (spec 11, "Checking whether it fits").
import type { Disc, DiscTrack, SourceFile } from "./types";

export const FIRST_PREGAP_MS = 2000;
export const MAX_TRACKS = 99;
export const MIN_TRACK_MS = 4000;
export const SAFETY_MS = 3000;
export const MP3_LIMIT_BYTES = 695 * 1024 * 1024;
export const FS_OVERHEAD = 1.02;

export interface CapacityResult {
  mode: "audio" | "mp3";
  usedMs: number;
  limitMs: number;
  usedBytes: number;
  limitBytes: number;
  trackCount: number;
  fits: boolean;
  fraction: number;
  problems: string[];
  perTrack: { id: string; ms: number; gapMs: number; bytes: number }[];
}

export function effectiveMs(t: Pick<DiscTrack, "trimStartMs" | "trimEndMs">, durationMs: number): number {
  return Math.max(0, durationMs - (t.trimStartMs || 0) - (t.trimEndMs || 0));
}

export function gapMs(i: number, t: DiscTrack, continuous: boolean): number {
  if (i === 0) return FIRST_PREGAP_MS;
  if (continuous) return 0;
  return Math.max(0, Math.min(2000, t.gapBeforeMs || 0));
}

export function mp3CanCopy(t: DiscTrack, s: SourceFile): boolean {
  return s.format === "mp3" && !t.trimStartMs && !t.trimEndMs && !t.fadeInMs && !t.fadeOutMs;
}

export function computeCapacity(
  disc: Pick<Disc, "mode" | "discCapacity" | "mp3Bitrate" | "continuousMix" | "tracks">,
  sources: Record<string, SourceFile>,
): CapacityResult {
  const problems: string[] = [];
  const perTrack: CapacityResult["perTrack"] = [];
  let usedMs = 0;
  let usedBytes = 0;
  disc.tracks.forEach((t, i) => {
    const s = sources[t.sourceId];
    if (!s) {
      problems.push(`Track ${i + 1}: file is missing from the library`);
      perTrack.push({ id: t.id, ms: 0, gapMs: 0, bytes: 0 });
      return;
    }
    const ms = effectiveMs(t, s.durationMs);
    if (disc.mode === "audio") {
      const g = gapMs(i, t, disc.continuousMix);
      usedMs += ms + g;
      if (ms < MIN_TRACK_MS) problems.push(`Track ${i + 1} is shorter than 4 seconds (the CD minimum)`);
      perTrack.push({ id: t.id, ms, gapMs: g, bytes: 0 });
    } else {
      usedMs += ms;
      const b = mp3CanCopy(t, s) && s.sizeBytes ? s.sizeBytes : Math.floor(((disc.mp3Bitrate * 1000) / 8) * (ms / 1000));
      usedBytes += b;
      perTrack.push({ id: t.id, ms, gapMs: 0, bytes: b });
    }
  });
  if (disc.mode === "audio") {
    const limitMs = disc.discCapacity * 60_000 - SAFETY_MS;
    if (disc.tracks.length > MAX_TRACKS) problems.push(`${disc.tracks.length} tracks: an audio CD holds at most ${MAX_TRACKS}`);
    if (usedMs > limitMs) problems.push("The playlist is longer than the disc");
    if (!disc.tracks.length) usedMs = 0;
    return {
      mode: "audio", usedMs, limitMs, usedBytes: 0, limitBytes: 0, trackCount: disc.tracks.length,
      fits: !problems.length, fraction: usedMs / limitMs, problems, perTrack,
    };
  }
  usedBytes = Math.floor(usedBytes * FS_OVERHEAD);
  if (usedBytes > MP3_LIMIT_BYTES) problems.push("The MP3 files are larger than the disc");
  return {
    mode: "mp3", usedMs, limitMs: 0, usedBytes, limitBytes: MP3_LIMIT_BYTES, trackCount: disc.tracks.length,
    fits: !problems.length, fraction: usedBytes / MP3_LIMIT_BYTES, problems, perTrack,
  };
}
