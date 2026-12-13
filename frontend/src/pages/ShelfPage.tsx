import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Badge, Button, DiscIcon, Empty, Modal } from "../components/ui";
import { api } from "../lib/api";
import { effectiveMs } from "../lib/capacity";
import { fmtDate, fmtMs, trackArtist, trackTitle } from "../lib/format";
import type { Disc, ShelfItem } from "../lib/types";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

export default function ShelfPage() {
  const [items, setItems] = useState<ShelfItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const refresh = () => api.shelf().then(setItems, toast.error);
  useEffect(() => {
    refresh();
  }, []);

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = await api.importProject(f);
      toast.success(r.droppedTracks ? `Imported. ${r.droppedTracks} track(s) were skipped because their audio isn't in your library.` : "Imported");
      navigate(`/disc/${r.discId}`);
    } catch (e) {
      toast.error(e);
    }
  };

  const newDisc = async () => {
    const d = await api.createDisc({ title: "Untitled Disc" }).catch(toast.error);
    if (d) navigate(`/disc/${d.id}`);
  };

  return (
    <div className="mx-auto max-w-7xl p-6">
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div>
          <h1 className="font-display text-2xl">The Shelf</h1>
          <div className="text-sm text-muted">Every disc you've made. One disc, one cover, one story at a time.</div>
        </div>
        <div className="ml-auto flex gap-2">
          <input ref={importRef} type="file" accept=".spindle,application/zip" className="hidden" onChange={(e) => importFile(e.target.files?.[0])} />
          <Button onClick={() => importRef.current?.click()}>Import .spindle…</Button>
          <Button variant="primary" onClick={newDisc}>+ New Disc</Button>
        </div>
      </div>
      {items && !items.length && (
        <Empty title="Nothing on the shelf yet">
          <div className="text-sm">Start a <button className="text-burn underline" onClick={newDisc}>new disc</button>: pick one disc's worth of songs, give it a name and a cover.</div>
        </Empty>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-x-6 gap-y-8">
        {items?.map((d) => (
          <button key={d.id} onClick={() => setOpen(d.id)} className="group text-left">
            <JewelCase thumb={d.thumbUrl} title={d.title} />
            <div className="mt-2.5 truncate font-semibold group-hover:text-burn">{d.title}</div>
            <div className="text-xs text-muted">
              {d.trackCount} tracks · {fmtMs(d.durationMs)} · {d.mode === "mp3" ? "MP3 CD" : "Audio CD"}
            </div>
            <div className="mt-1 flex gap-1">
              {d.burnCount > 0 ? <Badge tone="good">burned ×{d.burnCount}</Badge> : d.lastBurn?.kind === "simulate" && d.lastBurn.result === "success" ? <Badge tone="teal" title="Only test burns so far (nothing was written)">test burned</Badge> : <Badge>not burned</Badge>}
              <span className="text-[11px] text-faint">{fmtDate(d.createdAt)}</span>
            </div>
          </button>
        ))}
      </div>
      <DiscDetails id={open} onClose={() => setOpen(null)} onChanged={refresh} />
    </div>
  );
}

export function JewelCase({ thumb, title, className = "" }: { thumb: string | null; title: string; className?: string }) {
  return (
    <div className={`relative aspect-[142/125] rounded-[3px] bg-gradient-to-br from-[#3a3834] to-[#1d1c1a] p-[3%] pl-[7%] shadow-[0_10px_25px_rgba(0,0,0,.5)] transition-transform group-hover:-translate-y-1 ${className}`}>
      <div className="absolute inset-y-0 left-0 w-[5%] rounded-l-[3px] bg-gradient-to-r from-[#111] to-[#2a2825] [background-image:repeating-linear-gradient(180deg,#2a2825_0_2px,#191816_2px_4px)]" />
      <div className="relative h-full w-full overflow-hidden rounded-[1px] bg-panel2">
        {thumb ? (
          <img src={thumb} alt={title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#ece6da] p-3 text-center text-[#222]">
            <DiscIcon className="h-8 w-8 text-[#999]" />
            <div className="font-marker text-sm leading-tight">{title}</div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/20 via-transparent to-transparent" />
      </div>
    </div>
  );
}

function DiscDetails({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [disc, setDisc] = useState<Disc | null>(null);
  const [notes, setNotes] = useState("");
  const { byId, load, loaded } = useLibrary();
  const navigate = useNavigate();

  useEffect(() => {
    if (!id) return setDisc(null);
    if (!loaded) load().catch(() => undefined);
    api.disc(id).then((d) => {
      setDisc(d);
      setNotes(d.notes ?? "");
    }, toast.error);
  }, [id, load, loaded]);

  if (!id) return null;
  const saveNotes = async () => {
    if (!disc || notes === (disc.notes ?? "")) return;
    await api.patchDisc(disc.id, { notes }).catch(toast.error);
    onChanged();
  };
  const duplicate = async () => {
    const d = await api.duplicateDisc(id).catch(toast.error);
    if (d) navigate(`/disc/${d.id}`);
  };
  const remove = async () => {
    if (!confirm(`Delete "${disc?.title}" from the shelf? Your music files are not touched.`)) return;
    await api.deleteDisc(id).catch(toast.error);
    onClose();
    onChanged();
  };
  const burns = disc?.burns.filter((b) => b.kind !== "export") ?? [];

  return (
    <Modal open={!!id} onClose={onClose} title={disc?.title ?? "…"} wide>
      {disc && (
        <div className="grid gap-6 md:grid-cols-[240px_1fr]">
          <div>
            <JewelCase thumb={disc.thumbUrl} title={disc.title} />
            <div className="mt-4 flex flex-col gap-2">
              <Link to={`/disc/${disc.id}`}><Button className="w-full justify-center">Open</Button></Link>
              <Link to={`/disc/${disc.id}/burn`}><Button variant="primary" className="w-full justify-center">Burn another copy</Button></Link>
              <Button className="justify-center" onClick={duplicate}>Duplicate as new disc</Button>
              <a href={api.exportProjectUrl(disc.id, false)}><Button className="w-full justify-center" title="Settings and artwork; your audio files are matched again on import">Export .spindle</Button></a>
              <a href={api.exportProjectUrl(disc.id, true)}><Button className="w-full justify-center" title="Includes copies of the audio files (large)">Export .spindle + audio</Button></a>
              <Button variant="danger" className="justify-center" onClick={remove}>Delete</Button>
            </div>
          </div>
          <div className="min-w-0">
            {disc.subtitle && <div className="text-muted">{disc.subtitle}</div>}
            <div className="mb-3 text-xs text-faint">Made {fmtDate(disc.createdAt)} · {disc.mode === "mp3" ? `MP3 CD, ${disc.mp3Bitrate} kbps` : `Audio CD, ${disc.discCapacity} min`}</div>
            <label className="mb-4 block">
              <div className="mb-1 text-xs text-muted">Notes</div>
              <textarea className="field h-16 w-full resize-none" placeholder="Made for the Tahoe trip…" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} />
            </label>
            <ol className="mb-4 divide-y divide-line/60 rounded-lg border border-line">
              {disc.tracks.map((t, i) => {
                const s = byId[t.sourceId];
                return (
                  <li key={t.id} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                    <span className="w-6 text-right font-mono text-xs text-faint">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{trackTitle(t, s)} <span className="text-muted">— {trackArtist(t, s)}</span></span>
                    <span className="font-mono text-xs text-muted">{s ? fmtMs(effectiveMs(t, s.durationMs)) : "—"}</span>
                  </li>
                );
              })}
              {!disc.tracks.length && <li className="px-3 py-4 text-sm text-faint">No tracks yet.</li>}
            </ol>
            <div className="text-xs text-muted">
              <div className="mb-1 font-semibold text-text">Burn history</div>
              {!burns.length && <div className="text-faint">Never burned.</div>}
              {burns.map((b) => (
                <div key={b.id} className="flex gap-2 py-0.5">
                  <span>{new Date(b.at).toLocaleString()}</span>
                  <Badge tone={b.result === "success" ? "good" : b.result === "failed" ? "bad" : "muted"}>{b.kind === "simulate" ? "test" : b.result}</Badge>
                  <span className="text-faint">{b.drive} {b.speed}{b.verified ? " · verified" : ""}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
