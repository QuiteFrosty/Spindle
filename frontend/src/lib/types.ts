import type { ArtProject } from "./art/types";

export interface SourceFile {
  id: string;
  path: string;
  hash: string;
  sizeBytes: number;
  format: "flac" | "mp3" | "m4a" | "wav" | "ogg" | "aiff";
  codec: string | null;
  lossless: boolean;
  sampleRate: number;
  bitDepth: number | null;
  bitrateKbps: number | null;
  channels: number;
  durationMs: number;
  title: string;
  artist: string;
  album: string | null;
  albumArtist: string | null;
  trackNo: number | null;
  year: number | null;
  genre: string | null;
  hasArt: boolean;
  artUrl: string | null;
  tagsEdited: boolean;
  duplicateOf: string | null;
  uploaded: boolean;
  missing: boolean;
  addedAt: string;
}

export interface DiscTrack {
  id: string;
  sourceId: string;
  position?: number;
  titleOverride: string | null;
  artistOverride: string | null;
  trimStartMs: number;
  trimEndMs: number; // ms cut from the END
  fadeInMs: number;
  fadeOutMs: number;
  gapBeforeMs: number;
  gainDb: number | null;
}

export interface BurnRecord {
  id: string;
  at: string;
  kind: "audio" | "mp3" | "export" | "simulate";
  drive: string;
  speed: string;
  verified: boolean;
  result: "success" | "failed" | "cancelled";
  log: string | null;
}

export interface Disc {
  id: string;
  title: string;
  subtitle: string | null;
  performer: string;
  mode: "audio" | "mp3";
  discCapacity: 74 | 80;
  mp3Bitrate: 192 | 256 | 320;
  leveling: "off" | "track" | "album";
  targetLoudness: number;
  continuousMix: boolean;
  notes: string | null;
  tracks: DiscTrack[];
  art: ArtProject | null;
  thumbUrl: string | null;
  createdAt: string;
  updatedAt: string;
  burns: BurnRecord[];
}

export interface ShelfItem extends Omit<Disc, "tracks" | "art" | "burns"> {
  trackCount: number;
  durationMs: number;
  burnCount: number;
  lastBurn: BurnRecord | null;
}

export interface Job {
  id: string;
  kind: "scan" | "analyze" | "prepare" | "burn";
  discId: string | null;
  title: string;
  status: "queued" | "running" | "success" | "failed" | "cancelled";
  stage: string;
  message: string;
  progress: number | null;
  detail: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  cancellable: boolean;
  logTail: string[];
}

export interface MediaStatus {
  present: boolean | null;
  blank: boolean | null;
  kind: string;
  capacityFrames: number | null;
  writeSpeeds: number[];
  message: string;
}

export interface Drive {
  id: string;
  name: string;
  vendor: string;
  model: string;
  media: MediaStatus;
}

export interface DrivesResponse {
  burner: string;
  cdText: boolean;
  simulate: boolean;
  drives: Drive[];
  busy: boolean;
}

export interface Health {
  ok: boolean;
  version: string;
  burner: string;
  tools: Record<string, string | boolean | null>;
}
