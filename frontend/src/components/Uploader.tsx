import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { SourceFile } from "../lib/types";
import { filesFromDrop, isFileDrag, type PickedFile } from "../lib/upload";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

/** Uploads picked files in small batches and adds them to the library store. */
export function useUploader() {
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const upsert = useLibrary((s) => s.upsert);
  const upload = useCallback(
    async (files: PickedFile[]): Promise<SourceFile[]> => {
      if (!files.length) {
        toast.info("No audio files found in what you dropped (FLAC, MP3, M4A, WAV, OGG, AIFF).");
        return [];
      }
      const added: SourceFile[] = [];
      const failed: string[] = [];
      setBusy({ done: 0, total: files.length });
      for (let i = 0; i < files.length; i += 4) {
        const batch = files.slice(i, i + 4);
        try {
          const r = await api.upload(batch);
          added.push(...r.added);
          failed.push(...r.failed.map((f) => `${f.name}: ${f.error}`));
          upsert(r.added);
        } catch (e) {
          failed.push(e instanceof Error ? e.message : String(e));
        }
        setBusy({ done: Math.min(files.length, i + 4), total: files.length });
      }
      setBusy(null);
      if (added.length) toast.success(`Added ${added.length} file${added.length === 1 ? "" : "s"} to the library`);
      if (failed.length) toast.error(`${failed.length} file(s) failed: ${failed.slice(0, 2).join("; ")}`);
      return added;
    },
    [upsert],
  );
  return { upload, busy };
}

/** A full-window drop target while files are dragged over the page. */
export function WindowDrop({ onFiles, label }: { onFiles: (f: PickedFile[]) => void; label: string }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!isFileDrag(e)) return;
      depth++;
      setOver(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const over_ = (e: DragEvent) => {
      if (isFileDrag(e)) e.preventDefault();
    };
    const drop = async (e: DragEvent) => {
      if (!isFileDrag(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      onFiles(await filesFromDrop(e.dataTransfer));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over_);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over_);
      window.removeEventListener("drop", drop);
    };
  }, [onFiles]);
  if (!over) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-ink/80">
      <div className="rounded-2xl border-2 border-dashed border-burn px-10 py-8 text-lg text-burn">{label}</div>
    </div>
  );
}
