import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import type { CapacityResult } from "../../lib/capacity";
import { fmtMs, qualityBadge, trackArtist, trackTitle } from "../../lib/format";
import type { DiscTrack, SourceFile } from "../../lib/types";
import { ArtThumb, Badge, Button } from "../ui";
import TrimEditor from "./TrimEditor";

export interface Loudness {
  loudness: number;
  truePeak: number;
  gainDb: number;
  limited: boolean;
}

interface Props {
  tracks: DiscTrack[];
  sources: Record<string, SourceFile>;
  cap: CapacityResult;
  continuous: boolean;
  mode: "audio" | "mp3";
  loudness: Record<string, Loudness>;
  onReorder: (t: DiscTrack[]) => void;
  onChange: (id: string, p: Partial<DiscTrack>) => void;
  onRemove: (id: string) => void;
  onPreview: (index: number) => void;
  previewing: number | null;
}

export default function TrackList(p: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = p.tracks.findIndex((t) => t.id === e.active.id);
    const to = p.tracks.findIndex((t) => t.id === e.over!.id);
    p.onReorder(arrayMove(p.tracks, from, to));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
      <SortableContext items={p.tracks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ol className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-panel">
          {p.tracks.map((t, i) => (
            <Row key={t.id} i={i} t={t} p={p} open={open === t.id} toggle={() => setOpen(open === t.id ? null : t.id)} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function Row({ t, i, p, open, toggle }: { t: DiscTrack; i: number; p: Props; open: boolean; toggle: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: t.id });
  const s = p.sources[t.sourceId];
  const info = p.cap.perTrack[i];
  const ld = p.loudness[t.id];
  const pastLimit = (() => {
    if (p.mode !== "audio") return false;
    let sum = 0;
    for (let k = 0; k <= i; k++) sum += (p.cap.perTrack[k]?.ms ?? 0) + (p.cap.perTrack[k]?.gapMs ?? 0);
    return sum > p.cap.limitMs;
  })();
  const edited = t.trimStartMs || t.trimEndMs || t.fadeInMs || t.fadeOutMs;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined, position: "relative" }} className={`${isDragging ? "bg-panel2 shadow-2xl" : ""} ${pastLimit ? "bg-bad/5" : ""}`}>
      <div className="flex items-center gap-3 px-2 py-1.5">
        <button {...attributes} {...listeners} className="cursor-grab touch-none px-1 text-faint hover:text-text active:cursor-grabbing" aria-label="Drag to reorder" title="Drag to reorder">⠿</button>
        <span className={`w-6 text-right font-mono text-xs ${pastLimit ? "text-bad" : "text-faint"}`}>{String(i + 1).padStart(2, "0")}</span>
        <ArtThumb url={s?.artUrl ?? null} size={34} />
        <button className="min-w-0 flex-1 text-left" onClick={toggle}>
          <div className="truncate">{trackTitle(t, s)}{t.titleOverride && <span className="ml-1 text-[10px] text-teal">✎</span>}</div>
          <div className="truncate text-xs text-muted">{trackArtist(t, s)}{s?.album ? <span className="text-faint"> · {s.album}</span> : null}</div>
        </button>
        <div className="hidden items-center gap-1 sm:flex">
          {s ? <Badge tone={s.lossless ? "good" : "muted"}>{qualityBadge(s)}</Badge> : <Badge tone="bad">missing</Badge>}
          {s && !s.lossless && <Badge tone="warn" title="Lossy source: converting it to CD audio stops further loss but can't restore detail">lossy</Badge>}
          {edited ? <Badge tone="teal" title="Trimmed or faded">edit</Badge> : null}
          {ld && <Badge tone={ld.limited ? "warn" : "muted"} title={`Measured ${ld.loudness} LUFS, peak ${ld.truePeak} dBTP${ld.limited ? "; a limiter catches the loudest peaks" : ""}`}>{ld.loudness.toFixed(1)} LUFS</Badge>}
          {t.gainDb != null && <Badge tone="burn" title="Volume leveling gain">{t.gainDb > 0 ? "+" : ""}{t.gainDb.toFixed(1)} dB</Badge>}
        </div>
        {p.mode === "audio" && i > 0 && !p.continuous && t.gapBeforeMs !== 2000 && <span className="font-mono text-[10px] text-faint" title="Gap before this track">⟂{t.gapBeforeMs / 1000}s</span>}
        <span className="w-12 text-right font-mono text-xs text-muted">{info ? fmtMs(info.ms) : "—"}</span>
        <div className="flex">
          <Button size="sm" variant="ghost" onClick={toggle} title="Trim, fades, gap and names">{open ? "▴" : "▾"}</Button>
          {i < p.tracks.length - 1 && (
            <Button size="sm" variant="ghost" onClick={() => p.onPreview(i)} title="Preview the transition into the next track" className={p.previewing === i ? "text-burn" : ""}>
              {p.previewing === i ? "■" : "⇢"}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => p.onRemove(t.id)} title="Remove from disc">✕</Button>
        </div>
      </div>
      {open && s && <TrimEditor track={t} source={s} isFirst={i === 0} continuous={p.continuous} onChange={(patch) => p.onChange(t.id, patch)} />}
    </li>
  );
}
