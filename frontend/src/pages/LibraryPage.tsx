import { useEffect, useMemo, useRef, useState } from "react";
import { ArtThumb, Badge, Button, Empty, Field, Modal, ProgressBar } from "../components/ui";
import { useUploader, WindowDrop } from "../components/Uploader";
import { api, waitJob } from "../lib/api";
import { fmtBytes, fmtMs, qualityBadge } from "../lib/format";
import type { Job, SourceFile } from "../lib/types";
import { filesFromInput } from "../lib/upload";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

export default function LibraryPage() {
  const { sources, loaded, load, upsert, remove } = useLibrary();
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("");
  const [watch, setWatch] = useState<string | null>(null);
  const [scanJob, setScanJob] = useState<Job | null>(null);
  const [editing, setEditing] = useState<SourceFile | null>(null);
  const { upload, busy } = useUploader();
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    load().catch(toast.error);
    api.settings().then((s) => {
      setWatch(s.watchFolder ?? null);
      if (s.watchFolder) setFolder(s.watchFolder);
    }, () => undefined);
  }, [load]);

  const filtered = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sources.filter((s) => terms.every((t) => `${s.title} ${s.artist} ${s.album ?? ""} ${s.format}`.toLowerCase().includes(t)));
  }, [sources, q]);

  const stats = useMemo(() => {
    const total = sources.reduce((a, s) => a + s.durationMs, 0);
    return { total, lossless: sources.filter((s) => s.lossless).length, dups: sources.filter((s) => s.duplicateOf).length };
  }, [sources]);

  const scan = async (path = folder) => {
    if (!path.trim()) return toast.info("Type the path of a folder on this computer, e.g. ~/Music");
    try {
      const job = await api.scan(path.trim());
      setScanJob(job);
      const done = await waitJob(job, setScanJob);
      if (done.status === "success") {
        const r = done.result as { found: number; added: number; updated: number; failed: unknown[] };
        toast.success(`Scanned ${r.found} files: ${r.added} new, ${r.updated} updated${r.failed.length ? `, ${r.failed.length} unreadable` : ""}`);
        await load();
      } else toast.error(done.error ?? "Scan failed");
    } catch (e) {
      toast.error(e);
    } finally {
      setScanJob(null);
    }
  };

  const toggleWatch = async () => {
    try {
      const s = await api.saveSettings({ watchFolder: watch ? null : folder.trim() });
      setWatch(s.watchFolder ?? null);
      toast.success(s.watchFolder ? `Watching ${s.watchFolder} for new music` : "Stopped watching");
      if (s.watchFolder) scan(s.watchFolder);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="mx-auto max-w-6xl p-6">
      <WindowDrop onFiles={upload} label="Drop music files or folders to add them" />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <h1 className="font-display text-2xl">Library</h1>
          <div className="text-sm text-muted">
            {sources.length} files · {fmtMs(stats.total, true)} · {stats.lossless} lossless
            {stats.dups > 0 && <> · <span className="text-warn">{stats.dups} possible duplicates</span></>}
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          <input ref={fileRef} type="file" multiple accept="audio/*,.flac,.m4a,.aiff,.aif" className="hidden" onChange={(e) => upload(filesFromInput(e.target.files))} />
          <input ref={dirRef} type="file" className="hidden" {...({ webkitdirectory: "" } as object)} onChange={(e) => upload(filesFromInput(e.target.files))} />
          <Button onClick={() => fileRef.current?.click()}>Add files…</Button>
          <Button onClick={() => dirRef.current?.click()}>Add folder…</Button>
        </div>
      </div>

      <div className="mb-5 grid gap-3 rounded-xl border border-line bg-panel p-4 md:grid-cols-[1fr_auto]">
        <Field label="Scan a folder on this computer" hint="Files stay where they are; Spindle only reads them. Tag fixes are stored in Spindle, never written to your files.">
          <div className="flex gap-2">
            <input className="field w-full font-mono text-xs" placeholder="~/Music/Spindle" value={folder} onChange={(e) => setFolder(e.target.value)} onKeyDown={(e) => e.key === "Enter" && scan()} />
            <Button onClick={() => scan()} disabled={!!scanJob}>Scan</Button>
            <Button variant={watch ? "primary" : "subtle"} onClick={toggleWatch} title="Rescan this folder automatically every few seconds" disabled={!watch && !folder.trim()}>
              {watch ? "Watching" : "Watch"}
            </Button>
          </div>
        </Field>
        <div className="flex items-end text-xs text-faint md:w-56">Or drag files and folders anywhere onto this page to upload copies.</div>
        {(scanJob || busy) && (
          <div className="md:col-span-2">
            <div className="mb-1 text-xs text-muted">{scanJob ? scanJob.message || "Scanning…" : `Uploading ${busy!.done} / ${busy!.total}`}</div>
            <ProgressBar value={scanJob ? scanJob.progress : busy!.done / busy!.total} />
          </div>
        )}
      </div>

      <div className="mb-3 flex items-center gap-2">
        <input className="field w-80" placeholder="Search title, artist, album…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-xs text-faint">{filtered.length} shown</span>
      </div>

      {loaded && !sources.length ? (
        <Empty title="Your library is empty">
          <div className="max-w-md text-sm">
            Drop music files here, use <b>Add files</b>, or scan a folder. Spindle reads FLAC, MP3, M4A (AAC/ALAC), WAV, OGG and AIFF.
            No music handy? Run <code className="font-mono">python -m spindle.demo ~/Music/SpindleDemo</code> in backend/ and scan that folder.
          </div>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-panel text-left text-xs text-muted">
              <tr>
                <th className="w-12 p-2" />
                <th className="p-2">Title</th>
                <th className="p-2">Artist</th>
                <th className="hidden p-2 md:table-cell">Album</th>
                <th className="p-2 text-right">Length</th>
                <th className="p-2">Quality</th>
                <th className="w-28 p-2" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className="border-t border-line/60 hover:bg-panel/60">
                  <td className="p-2"><ArtThumb url={s.artUrl} size={32} /></td>
                  <td className="p-2">
                    <div className="flex items-center gap-2">
                      <span className={s.missing ? "text-bad line-through" : ""}>{s.title}</span>
                      {s.tagsEdited && <Badge tone="teal" title="Tags fixed in Spindle">edited</Badge>}
                      {s.duplicateOf && <Badge tone="warn" title="Same file or same artist, title and length as another library file">duplicate?</Badge>}
                      {s.missing && <Badge tone="bad">missing</Badge>}
                    </div>
                  </td>
                  <td className="p-2 text-muted">{s.artist}</td>
                  <td className="hidden p-2 text-muted md:table-cell">{s.album}</td>
                  <td className="p-2 text-right font-mono text-xs">{fmtMs(s.durationMs)}</td>
                  <td className="p-2">
                    <div className="flex gap-1">
                      <Badge tone={s.lossless ? "good" : "muted"} title={`${fmtBytes(s.sizeBytes)} · ${s.channels} ch`}>{qualityBadge(s)}</Badge>
                      {!s.lossless && <Badge tone="warn" title="Lossy source: burning it to CD won't bring back lost detail, it just stops it getting worse.">lossy</Badge>}
                    </div>
                  </td>
                  <td className="p-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        try {
                          await api.deleteSource(s.id);
                          remove(s.id);
                        } catch (e) {
                          toast.error(e);
                        }
                      }}
                      title="Remove from the library (your file is not deleted unless it was uploaded into Spindle)"
                    >
                      ✕
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TagEditor source={editing} onClose={() => setEditing(null)} onSaved={(s) => upsert([s])} />
    </div>
  );
}

function TagEditor({ source, onClose, onSaved }: { source: SourceFile | null; onClose: () => void; onSaved: (s: SourceFile) => void }) {
  const [form, setForm] = useState({ title: "", artist: "", album: "", year: "" });
  useEffect(() => {
    if (source) setForm({ title: source.title, artist: source.artist, album: source.album ?? "", year: source.year ? String(source.year) : "" });
  }, [source]);
  if (!source) return null;
  const save = async () => {
    try {
      const s = await api.editSource(source.id, { title: form.title, artist: form.artist, album: form.album || null, year: form.year ? parseInt(form.year) : null });
      onSaved(s);
      onClose();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Modal open={!!source} onClose={onClose} title="Fix tags">
      <div className="space-y-3">
        <div className="truncate font-mono text-[11px] text-faint" title={source.path}>{source.path}</div>
        {(["title", "artist", "album", "year"] as const).map((k) => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
            <input className="field w-full" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </Field>
        ))}
        <div className="text-xs text-faint">Changes are saved in Spindle only. The original file is not modified.</div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}
