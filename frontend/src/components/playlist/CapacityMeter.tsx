import type { CapacityResult } from "../../lib/capacity";
import { fmtBytes, fmtMs } from "../../lib/format";

const SHADES = ["#ff7a45", "#e86a3a", "#ff9b6b", "#d9602f"];

/** Real-time disc usage (spec 5.2): time out of 80:00 (or 74:00) / size out of ~700 MB. */
export default function CapacityMeter({ cap }: { cap: CapacityResult }) {
  const audio = cap.mode === "audio";
  const limit = audio ? cap.limitMs : cap.limitBytes;
  const used = audio ? cap.usedMs : cap.usedBytes;
  const scale = Math.max(limit, used) || 1;
  const over = used > limit;
  const left = limit - used;
  let x = 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline gap-3">
        <div className={`font-mono text-2xl ${over ? "text-bad" : cap.fraction > 0.92 ? "text-warn" : "text-good"}`}>
          {audio ? fmtMs(cap.usedMs) : fmtBytes(cap.usedBytes)}
        </div>
        <div className="text-sm text-muted">
          of {audio ? fmtMs(cap.limitMs) : fmtBytes(cap.limitBytes)}
          <span className="ml-2">{over ? <span className="text-bad">{audio ? fmtMs(-left) : fmtBytes(-left)} over</span> : <>{audio ? fmtMs(left) : fmtBytes(left)} free</>}</span>
        </div>
        <div className="ml-auto font-mono text-xs text-muted">
          {audio ? <span className={cap.trackCount > 99 ? "text-bad" : ""}>{cap.trackCount} / 99 tracks</span> : <>{cap.trackCount} files · {fmtMs(cap.usedMs, true)} of music</>}
        </div>
      </div>
      <div className="relative h-5 overflow-hidden rounded-md bg-line" role="meter" aria-valuenow={used} aria-valuemax={limit}>
        {cap.perTrack.map((t, i) => {
          const w = ((audio ? t.ms + t.gapMs : t.bytes) / scale) * 100;
          const start = x;
          x += w;
          const pastLimit = ((start + w) / 100) * scale > limit + 1;
          return <div key={t.id} className="absolute inset-y-0 border-r border-ink/50" style={{ left: `${start}%`, width: `${w}%`, background: pastLimit ? "#e5534b" : SHADES[i % SHADES.length] }} title={`Track ${i + 1}: ${audio ? fmtMs(t.ms) : fmtBytes(t.bytes)}`} />;
        })}
        <div className="absolute inset-y-0 w-0.5 bg-text/80" style={{ left: `${(limit / scale) * 100}%` }} title="End of the disc" />
      </div>
      {cap.problems.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-bad">
          {cap.problems.slice(0, 4).map((p) => <li key={p}>• {p}</li>)}
        </ul>
      )}
    </div>
  );
}
