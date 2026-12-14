import { create } from "zustand";
import { api } from "../lib/api";
import { normalizeArt } from "../lib/art/factory";
import type { ArtContext, ArtProject, CanvasDoc, Layer, SurfaceKind } from "../lib/art/types";
import { effectiveMs } from "../lib/capacity";
import { trackArtist, trackTitle } from "../lib/format";
import type { Disc, DiscTrack, SourceFile } from "../lib/types";
import { toast } from "./toast";

const SAVE_DELAY = 450;
const HISTORY = 80;

interface DiscState {
  disc: Disc | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  load: (id: string) => Promise<void>;
  update: (patch: Partial<Disc>) => void;
  setTracks: (tracks: DiscTrack[]) => void;
  updateTrack: (id: string, patch: Partial<DiscTrack>) => void;
  flush: () => Promise<void>;
  // art editing
  surface: SurfaceKind;
  selectedId: string | null;
  past: ArtProject[];
  future: ArtProject[];
  setSurface: (s: SurfaceKind) => void;
  select: (id: string | null) => void;
  setArt: (art: ArtProject, opts?: { coalesce?: string }) => void;
  updateDoc: (surface: SurfaceKind, fn: (d: CanvasDoc) => CanvasDoc, coalesce?: string) => void;
  updateLayer: (id: string, patch: Partial<Layer>, coalesce?: string) => void;
  undo: () => void;
  redo: () => void;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let pending: Partial<Disc> = {};
let inflight: Promise<void> | null = null;
let lastCoalesce: { key: string; at: number } | null = null;

export const useDisc = create<DiscState>((set, get) => {
  async function save() {
    timer = null;
    const id = get().disc?.id;
    if (!id || !Object.keys(pending).length) return;
    const patch = pending;
    pending = {};
    set({ saving: true });
    const run = (async () => {
      try {
        const saved = await api.patchDisc(id, patch);
        // keep local edits made while saving; refresh server-computed fields
        const cur = get().disc;
        if (cur && cur.id === saved.id) set({ disc: { ...cur, thumbUrl: saved.thumbUrl, updatedAt: saved.updatedAt, burns: saved.burns } });
      } catch (e) {
        toast.error(e);
      } finally {
        set({ saving: false });
      }
    })();
    inflight = run;
    await run;
    inflight = null;
  }

  function schedule(patch: Partial<Disc>) {
    pending = { ...pending, ...patch };
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY);
  }

  function pushHistory(prev: ArtProject | null, coalesce?: string) {
    if (!prev) return;
    const now = Date.now();
    if (coalesce && lastCoalesce && lastCoalesce.key === coalesce && now - lastCoalesce.at < 800) {
      lastCoalesce.at = now;
      return; // one undo step for a slider drag or a burst of typing
    }
    lastCoalesce = coalesce ? { key: coalesce, at: now } : null;
    set((s) => ({ past: [...s.past.slice(-HISTORY), prev], future: [] }));
  }

  return {
    disc: null,
    loading: false,
    saving: false,
    error: null,
    surface: "front",
    selectedId: null,
    past: [],
    future: [],

    load: async (id) => {
      if (get().disc?.id !== id) set({ disc: null, past: [], future: [], selectedId: null });
      set({ loading: true, error: null });
      try {
        await get().flush();
        const disc = await api.disc(id);
        set({ disc: { ...disc, art: normalizeArt(disc.art) }, loading: false });
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e), loading: false });
      }
    },
    update: (patch) => {
      const d = get().disc;
      if (!d) return;
      set({ disc: { ...d, ...patch } });
      schedule(patch);
    },
    setTracks: (tracks) => {
      const d = get().disc;
      if (!d) return;
      const fixed = tracks.map((t, i) => (i === 0 ? { ...t, gapBeforeMs: 2000 } : t));
      set({ disc: { ...d, tracks: fixed } });
      schedule({ tracks: fixed });
    },
    updateTrack: (id, patch) => {
      const d = get().disc;
      if (!d) return;
      get().setTracks(d.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    },
    flush: async () => {
      if (timer) {
        clearTimeout(timer);
        await save();
      } else if (inflight) await inflight;
    },

    setSurface: (surface) => set({ surface, selectedId: null }),
    select: (selectedId) => set({ selectedId }),
    setArt: (art, opts) => {
      const d = get().disc;
      if (!d) return;
      pushHistory(d.art, opts?.coalesce);
      set({ disc: { ...d, art } });
      schedule({ art });
    },
    updateDoc: (surface, fn, coalesce) => {
      const art = get().disc?.art;
      if (!art) return;
      const doc = art[surface];
      if (!doc) return;
      get().setArt({ ...art, template: art.template, [surface]: fn(doc) }, { coalesce });
    },
    updateLayer: (id, patch, coalesce) => {
      const { surface } = get();
      get().updateDoc(surface, (doc) => ({ ...doc, layers: doc.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) }), coalesce ?? `layer:${id}:${Object.keys(patch).join(",")}`);
    },
    undo: () => {
      const { past, disc } = get();
      if (!past.length || !disc?.art) return;
      const prev = past[past.length - 1];
      lastCoalesce = null;
      set({ past: past.slice(0, -1), future: [disc.art, ...get().future].slice(0, HISTORY), disc: { ...disc, art: prev } });
      schedule({ art: prev });
    },
    redo: () => {
      const { future, disc } = get();
      if (!future.length || !disc?.art) return;
      const next = future[0];
      lastCoalesce = null;
      set({ future: future.slice(1), past: [...get().past, disc.art], disc: { ...disc, art: next } });
      schedule({ art: next });
    },
  };
});

/** Everything the artwork needs to know about the disc (tokens, track list). */
export function artContext(disc: Disc, sources: Record<string, SourceFile>): ArtContext {
  const tracks = disc.tracks.map((t, i) => {
    const s = sources[t.sourceId];
    return {
      n: i + 1,
      title: trackTitle(t, s),
      artist: trackArtist(t, s),
      durationMs: s ? effectiveMs(t, s.durationMs) : 0,
      sourceId: t.sourceId,
      hasArt: !!s?.hasArt,
    };
  });
  const totalMs = tracks.reduce((a, t) => a + t.durationMs, 0);
  return {
    title: disc.title,
    subtitle: disc.subtitle ?? "",
    performer: disc.performer,
    notes: disc.notes ?? "",
    date: new Date(disc.createdAt),
    tracks,
    totalMs,
  };
}

/** Unique album-art sources in playlist order (one per album). */
export function artSources(disc: Disc, sources: Record<string, SourceFile>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of disc.tracks) {
    const s = sources[t.sourceId];
    if (!s?.hasArt) continue;
    const key = s.album ? `${s.albumArtist ?? s.artist}|${s.album}` : s.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s.id);
  }
  return out;
}
