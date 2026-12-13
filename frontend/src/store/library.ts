import { create } from "zustand";
import { api } from "../lib/api";
import type { SourceFile } from "../lib/types";

interface LibraryState {
  sources: SourceFile[];
  byId: Record<string, SourceFile>;
  loaded: boolean;
  load: () => Promise<void>;
  upsert: (list: SourceFile[]) => void;
  remove: (id: string) => void;
}

const index = (list: SourceFile[]) => Object.fromEntries(list.map((s) => [s.id, s]));

export const useLibrary = create<LibraryState>((set, get) => ({
  sources: [],
  byId: {},
  loaded: false,
  load: async () => {
    const sources = await api.library();
    set({ sources, byId: index(sources), loaded: true });
  },
  upsert: (list) => {
    const map = { ...get().byId, ...index(list) };
    const sources = Object.values(map).sort(
      (a, b) => a.artist.localeCompare(b.artist) || (a.album ?? "").localeCompare(b.album ?? "") || (a.trackNo ?? 0) - (b.trackNo ?? 0),
    );
    set({ sources, byId: map });
  },
  remove: (id) => {
    const sources = get().sources.filter((s) => s.id !== id);
    set({ sources, byId: index(sources) });
  },
}));
