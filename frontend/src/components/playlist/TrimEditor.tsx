import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { fmtMsPrecise } from "../../lib/format";
import type { DiscTrack, SourceFile } from "../../lib/types";
import { Button, Field } from "../ui";

const H = 96;

/** Waveform view for trimming and fades (spec 5.2 per-track controls). */
export default function TrimEditor({
  track, source, onChange, isFirst, continuous,
}: { track: DiscTrack; source: SourceFile; onChange: (p: Partial<DiscTrack>) => void; isFirst: boolean; continuous: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [width, setWidth] = useState(600);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const drag = useRef<"start" | "end" | null>(null);
  const dur = source.durationMs;
  const endMs = dur - track.trimEndMs;

  useEffect(() => {
    let alive = true;
    api.peaks(source.id, 1600).then((p) => alive && setPeaks(p.peaks), () => alive && setPeaks([]));
    return () => {
      alive = false;
    };
  }, [source.id]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => audio.current?.pause(), []);

  // draw
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = H * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, H);
    g.fillStyle = "#121110";
    g.fillRect(0, 0, width, H);
    const x = (ms: number) => (ms / dur) * width;
    const xs = x(track.trimStartMs);
    const xe = x(endMs);
    if (peaks?.length) {
      const mid = H / 2;
      for (let px = 0; px < width; px++) {
        const i = Math.floor((px / width) * peaks.length);
        const v = peaks[i] ?? 0;
        const inside = px >= xs && px <= xe;
        let amp = v;
        if (inside) {
          const ms = (px / width) * dur;
          if (track.fadeInMs && ms < track.trimStartMs + track.fadeInMs) amp *= (ms - track.trimStartMs) / track.fadeInMs;
          if (track.fadeOutMs && ms > endMs - track.fadeOutMs) amp *= (endMs - ms) / track.fadeOutMs;
        }
        g.fillStyle = inside ? "#ff9b6b" : "#3a3631";
        const h = Math.max(1, amp * (H / 2 - 6));
        g.fillRect(px, mid - h, 1, h * 2);
      }
    } else {
      g.fillStyle = "#6b655a";
      g.font = "12px Inter";
      g.fillText(peaks ? "No waveform" : "Reading waveform…", 10, H / 2);
    }
    // trimmed areas
    g.fillStyle = "rgba(0,0,0,.45)";
    g.fillRect(0, 0, xs, H);
    g.fillRect(xe, 0, width - xe, H);
    // fade ramps
    g.strokeStyle = "#6ec5b8";
    g.lineWidth = 1.5;
    if (track.fadeInMs) {
      g.beginPath();
      g.moveTo(xs, H - 4);
      g.lineTo(x(track.trimStartMs + track.fadeInMs), 4);
      g.stroke();
    }
    if (track.fadeOutMs) {
      g.beginPath();
      g.moveTo(x(endMs - track.fadeOutMs), 4);
      g.lineTo(xe, H - 4);
      g.stroke();
    }
    // handles
    for (const hx of [xs, xe]) {
      g.fillStyle = "#ff7a45";
      g.fillRect(hx - 1, 0, 2, H);
      g.fillRect(hx - 5, 0, 10, 10);
    }
    if (playhead !== null) {
      g.fillStyle = "#ece6da";
      g.fillRect(x(playhead), 0, 1.5, H);
    }
  }, [peaks, width, track, dur, endMs, playhead]);

  const msAt = (clientX: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((clientX - r.left) / r.width) * dur));
  };

  const onDown = (e: React.PointerEvent) => {
    const ms = msAt(e.clientX);
    const px = (ms / dur) * width;
    const xs = (track.trimStartMs / dur) * width;
    const xe = (endMs / dur) * width;
    if (Math.abs(px - xs) < 8) drag.current = "start";
    else if (Math.abs(px - xe) < 8) drag.current = "end";
    else {
      playFrom(ms);
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const ms = Math.round(msAt(e.clientX) / 10) * 10;
    if (drag.current === "start") onChange({ trimStartMs: Math.max(0, Math.min(ms, endMs - 1000)) });
    else onChange({ trimEndMs: Math.max(0, Math.min(dur - ms, dur - track.trimStartMs - 1000)) });
  };
  const onUp = () => {
    drag.current = null;
  };

  const playFrom = (ms: number) => {
    let a = audio.current;
    if (!a) {
      a = new Audio(api.audioUrl(source.id));
      audio.current = a;
      a.addEventListener("timeupdate", () => {
        const t = a!.currentTime * 1000;
        setPlayhead(t);
        if (t >= dur - trimEndRef.current) {
          a!.pause();
        }
      });
      a.addEventListener("pause", () => setPlaying(false));
      a.addEventListener("play", () => setPlaying(true));
    }
    a.currentTime = ms / 1000;
    void a.play();
  };
  const trimEndRef = useRef(track.trimEndMs);
  trimEndRef.current = track.trimEndMs;

  const num = (v: string) => Math.max(0, Math.round(parseFloat(v || "0") * 1000));

  return (
    <div className="space-y-3 border-t border-line/60 bg-ink/50 px-3 py-3">
      <div ref={wrap} className="relative">
        <canvas
          ref={canvas}
          style={{ width: "100%", height: H, cursor: drag.current ? "ew-resize" : "pointer" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          className="rounded-md"
        />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Button size="sm" onClick={() => (playing ? audio.current?.pause() : playFrom(track.trimStartMs))}>{playing ? "❚❚ Pause" : "▶ Play from start"}</Button>
        <Button size="sm" variant="ghost" onClick={() => playFrom(Math.max(track.trimStartMs, endMs - 8000))}>▶ Last 8 s</Button>
        <Field label="Start at (s)">
          <input className="field w-20" type="number" step="0.1" min={0} value={(track.trimStartMs / 1000).toFixed(1)} onChange={(e) => onChange({ trimStartMs: Math.min(num(e.target.value), dur - track.trimEndMs - 1000) })} />
        </Field>
        <Field label="Cut from end (s)">
          <input className="field w-20" type="number" step="0.1" min={0} value={(track.trimEndMs / 1000).toFixed(1)} onChange={(e) => onChange({ trimEndMs: Math.min(num(e.target.value), dur - track.trimStartMs - 1000) })} />
        </Field>
        <Field label="Fade in (s)">
          <input className="field w-16" type="number" step="0.5" min={0} value={track.fadeInMs / 1000} onChange={(e) => onChange({ fadeInMs: Math.min(num(e.target.value), 30000) })} />
        </Field>
        <Field label="Fade out (s)">
          <input className="field w-16" type="number" step="0.5" min={0} value={track.fadeOutMs / 1000} onChange={(e) => onChange({ fadeOutMs: Math.min(num(e.target.value), 30000) })} />
        </Field>
        <Field label="Gap before">
          <select className="field" disabled={isFirst || continuous} value={isFirst ? 2000 : continuous ? 0 : track.gapBeforeMs} onChange={(e) => onChange({ gapBeforeMs: parseInt(e.target.value) })} title={isFirst ? "Track 1 always has a 2 s pregap (CD standard)" : continuous ? "Continuous mix: no gaps" : ""}>
            {[0, 500, 1000, 1500, 2000].map((v) => <option key={v} value={v}>{v / 1000} s</option>)}
          </select>
        </Field>
        <div className="ml-auto text-right font-mono text-xs text-muted">
          plays {fmtMsPrecise(track.trimStartMs)} → {fmtMsPrecise(endMs)}
          <br />length {fmtMsPrecise(endMs - track.trimStartMs)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Title on this disc">
          <input className="field w-full" placeholder={source.title} value={track.titleOverride ?? ""} onChange={(e) => onChange({ titleOverride: e.target.value || null })} />
        </Field>
        <Field label="Artist on this disc">
          <input className="field w-full" placeholder={source.artist} value={track.artistOverride ?? ""} onChange={(e) => onChange({ artistOverride: e.target.value || null })} />
        </Field>
      </div>
    </div>
  );
}
