import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import CapacityMeter from "../components/playlist/CapacityMeter";
import LibraryBrowser from "../components/playlist/LibraryBrowser";
import { TransitionPlayer } from "../components/playlist/preview";
import TrackList, { type Loudness } from "../components/playlist/TrackList";
import { Button, Empty, ProgressBar, Segmented, Toggle } from "../components/ui";
import { useUploader, WindowDrop } from "../components/Uploader";
import { api, waitJob } from "../lib/api";
import { computeCapacity, effectiveMs, gapMs } from "../lib/capacity";
import type { DiscTrack, Job } from "../lib/types";
import type { PickedFile } from "../lib/upload";
import { uid } from "../lib/art/factory";
import { useDisc } from "../store/disc";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

const TARGETS = [
  { value: -14, label: "Streaming −14", title: "About the level of streaming services" },
  { value: -11, label: "Car −11", title: "Louder, for road noise" },
];

export default function BuildPage() {
  const { disc, update, setTracks, updateTrack, load, flush } = useDisc();
  const { sources, byId } = useLibrary();
  const { upload, busy } = useUploader();
  const [job, setJob] = useState<Job | null>(null);
  const [loudness, setLoudness] = useState<Record<string, Loudness>>({});
  const [previewing, setPreviewing] = useState<number | null>(null);
  const player = useRef<TransitionPlayer | null>(null);

  useEffect(() => {
    const p = new TransitionPlayer();
    p.onState = (s) => !s.playing && setPreviewing(null);
    player.current = p;
    return () => p.stop();
  }, []);

  const cap = useMemo(() => (disc ? computeCapacity(disc, byId) : null), [disc, byId]);
  const onDisc = useMemo(() => new Set(disc?.tracks.map((t) => t.sourceId)), [disc?.tracks]);
  if (!disc || !cap) return null;

  const add = (ids: string[]) => {
    const fresh: DiscTrack[] = ids.map((sourceId) => ({
      id: uid(), sourceId, titleOverride: null, artistOverride: null, trimStartMs: 0, trimEndMs: 0, fadeInMs: 0, fadeOutMs: 0,
      gapBeforeMs: 2000, gainDb: null,
    }));
    setTracks([...disc.tracks, ...fresh]);
  };

  const dropFiles = async (files: PickedFile[]) => {
    const added = await upload(files);
    if (added.length) add(added.map((s) => s.id));
  };

  const analyze = async () => {
    await flush();
    try {
      const j = await api.analyze(disc.id);
      setJob(j);
      const done = await waitJob(j, setJob);
      if (done.status === "success") {
        const r = done.result as { discLoudness: number; tracks: ({ id: string } & Loudness)[] };
        setLoudness(Object.fromEntries(r.tracks.map((t) => [t.id, t])));
        toast.success(`Disc loudness ${r.discLoudness} LUFS. ${disc.leveling === "off" ? "Turn on leveling to apply gains." : "Gains updated."}`);
        await load(disc.id);
      } else toast.error(done.error ?? "Analysis failed");
    } catch (e) {
      toast.error(e);
    } finally {
      setJob(null);
    }
  };

  const preview = (i: number) => {
    if (previewing === i) return player.current?.stop();
    const a = disc.tracks[i];
    const b = disc.tracks[i + 1];
    const sa = byId[a.sourceId];
    const sb = byId[b.sourceId];
    if (!sa || !sb) return;
    setPreviewing(i);
    const g = (t: DiscTrack) => (disc.leveling !== "off" && t.gainDb != null ? Math.min(t.gainDb, 12) : 0);
    player.current!
      .play(
        { url: api.audioUrl(sa.id), startSec: a.trimStartMs / 1000, endSec: (sa.durationMs - a.trimEndMs) / 1000, gainDb: g(a), fadeInSec: a.fadeInMs / 1000, fadeOutSec: a.fadeOutMs / 1000 },
        { url: api.audioUrl(sb.id), startSec: b.trimStartMs / 1000, endSec: (sb.durationMs - b.trimEndMs) / 1000, gainDb: g(b), fadeInSec: b.fadeInMs / 1000, fadeOutSec: b.fadeOutMs / 1000 },
        disc.mode === "audio" ? gapMs(i + 1, b, disc.continuousMix) / 1000 : 0,
      )
      .catch((e) => {
        toast.error(e);
        setPreviewing(null);
      });
  };

  const lossy = disc.tracks.filter((t) => byId[t.sourceId] && !byId[t.sourceId].lossless).length;
  const totalMusic = disc.tracks.reduce((a, t) => a + (byId[t.sourceId] ? effectiveMs(t, byId[t.sourceId].durationMs) : 0), 0);

  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-[340px_1fr]">
      <WindowDrop onFiles={dropFiles} label="Drop music to add it to this disc" />
      <aside className="hidden min-h-0 border-r border-line bg-panel/40 lg:block">
        <LibraryBrowser sources={sources} onDisc={onDisc} onAdd={add} />
      </aside>
      <section className="min-h-0 overflow-auto p-5">
        <div className="mb-4 grid gap-4 rounded-xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Segmented
              value={disc.mode}
              onChange={(mode) => update({ mode })}
              options={[
                { value: "audio", label: "Audio CD", title: "Plays in every CD player. Up to 80 minutes, 99 tracks." },
                { value: "mp3", label: "MP3 CD", title: "Many hours of music, but only plays in MP3-capable players" },
              ]}
            />
            {disc.mode === "audio" ? (
              <Segmented size="sm" value={disc.discCapacity} onChange={(discCapacity) => update({ discCapacity })} options={[{ value: 80, label: "80 min" }, { value: 74, label: "74 min" }]} />
            ) : (
              <Segmented size="sm" value={disc.mp3Bitrate} onChange={(mp3Bitrate) => update({ mp3Bitrate })} options={[192, 256, 320].map((v) => ({ value: v as 192 | 256 | 320, label: `${v} kbps` }))} />
            )}
            {disc.mode === "audio" && (
              <Toggle checked={disc.continuousMix} onChange={(continuousMix) => update({ continuousMix })} label="Continuous mix" title="No gaps anywhere: for live albums and DJ mixes" />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted">Volume leveling</span>
              <Segmented
                size="sm"
                value={disc.leveling}
                onChange={(leveling) => update({ leveling })}
                options={[
                  { value: "off", label: "Off" },
                  { value: "track", label: "Per track", title: "Every song equally loud" },
                  { value: "album", label: "Album", title: "Keeps loud and quiet songs in proportion while matching the disc's overall level" },
                ]}
              />
            </div>
            {disc.leveling !== "off" && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted">Target</span>
                <Segmented size="sm" value={TARGETS.some((t) => t.value === disc.targetLoudness) ? disc.targetLoudness : 0} onChange={(v) => v && update({ targetLoudness: v })} options={[...TARGETS, ...(TARGETS.some((t) => t.value === disc.targetLoudness) ? [] : [{ value: 0, label: `${disc.targetLoudness} LUFS` }])]} />
                <input type="range" min={-20} max={-8} step={0.5} value={disc.targetLoudness} onChange={(e) => update({ targetLoudness: parseFloat(e.target.value) })} className="w-24" title={`${disc.targetLoudness} LUFS`} />
              </div>
            )}
            <Button size="sm" onClick={analyze} disabled={!!job || !disc.tracks.length} title="Measure every track's loudness (FFmpeg EBU R128)">
              {job ? "Measuring…" : "Measure loudness"}
            </Button>
          </div>
          {job && <ProgressBar value={job.progress} tone="teal" />}
          <CapacityMeter cap={cap} />
          {disc.mode === "mp3" && (
            <div className="text-xs text-faint">
              MP3 discs only play in compatible players (many cars from the mid-2000s on). Files are named "01 - Artist - Title.mp3" so they play in order; MP3 sources are copied, not re-encoded. {Math.round(totalMusic / 60000)} min of music.
            </div>
          )}
          {lossy > 0 && disc.mode === "audio" && (
            <div className="text-xs text-faint">{lossy} lossy source{lossy > 1 ? "s" : ""}: converting to CD audio keeps what's there but can't restore detail the MP3/AAC encoder threw away.</div>
          )}
        </div>

        {!disc.tracks.length ? (
          <Empty title="This disc is empty">
            <div className="text-sm">Add songs from the library on the left, or drop music files anywhere on this page.</div>
            {busy && <div className="w-64"><ProgressBar value={busy.done / busy.total} /></div>}
          </Empty>
        ) : (
          <>
            <TrackList
              tracks={disc.tracks}
              sources={byId}
              cap={cap}
              continuous={disc.continuousMix}
              mode={disc.mode}
              loudness={loudness}
              onReorder={setTracks}
              onChange={updateTrack}
              onRemove={(id) => setTracks(disc.tracks.filter((t) => t.id !== id))}
              onPreview={preview}
              previewing={previewing}
            />
            <div className="mt-4 flex items-center gap-3">
              <span className="text-xs text-faint">Drag ⠿ to reorder. ⇢ previews the last 10 s of a track into the first 10 s of the next.</span>
              <Link to={`/disc/${disc.id}/art`} className="ml-auto"><Button variant="primary">Design the case →</Button></Link>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
