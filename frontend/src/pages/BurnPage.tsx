import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Badge, Button, DiscIcon, ProgressBar, Toggle } from "../components/ui";
import { api, watchJob } from "../lib/api";
import { computeCapacity } from "../lib/capacity";
import { fmtDate, fmtMs } from "../lib/format";
import type { Drive, DrivesResponse, Job } from "../lib/types";
import { useDisc } from "../store/disc";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

const SPEEDS = [4, 8, 16, 24, 32, 48];

const STAGES: { id: string; label: string }[] = [
  { id: "check", label: "Check disc" },
  { id: "prepare", label: "Prepare audio" },
  { id: "leadin", label: "Lead-in" },
  { id: "write", label: "Write tracks" },
  { id: "finishing", label: "Finish" },
  { id: "verify", label: "Verify" },
  { id: "done", label: "Done" },
];

const INSTALL_HINT: Record<string, string> = {
  linux: "Install cdrdao (and xorriso for MP3 discs): sudo apt install cdrdao xorriso",
  win: "Install ImgBurn (free) from imgburn.com; Spindle finds it automatically.",
  mac: "macOS has drutil built in. Check that your drive is connected.",
};

function platform(): "linux" | "win" | "mac" {
  const p = navigator.platform.toLowerCase();
  return p.includes("win") ? "win" : p.includes("mac") ? "mac" : "linux";
}

function mediaBadge(d: Drive) {
  const m = d.media;
  if (m.present === false) return <Badge tone="warn">No disc</Badge>;
  if (m.present === null) return <Badge>Unknown</Badge>;
  if (m.kind === "DVD") return <Badge tone="bad">DVD</Badge>;
  if (m.blank === false) return <Badge tone="bad">{m.kind || "Disc"} · not blank</Badge>;
  const mins = m.capacityFrames ? Math.round(m.capacityFrames / 75 / 60) : null;
  return <Badge tone={m.kind === "CD-RW" ? "warn" : "good"}>Blank {m.kind || "CD-R"}{mins ? ` · ${mins} min` : ""}</Badge>;
}

export default function BurnPage() {
  const { disc, load, flush } = useDisc();
  const { byId } = useLibrary();
  const [drives, setDrives] = useState<DrivesResponse | null>(null);
  const [loadingDrives, setLoadingDrives] = useState(false);
  const [drive, setDrive] = useState("");
  const [speed, setSpeed] = useState(16);
  const [verify, setVerify] = useState(true);
  const [eject, setEject] = useState(true);
  const [simulate, setSimulate] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [exportJob, setExportJob] = useState<Job | null>(null);
  const [showLog, setShowLog] = useState(false);

  const refresh = useCallback(async () => {
    setLoadingDrives(true);
    try {
      const r = await api.drives();
      setDrives(r);
      setDrive((cur) => (cur && r.drives.some((d) => d.id === cur) ? cur : r.drives[0]?.id ?? ""));
    } catch (e) {
      toast.error(e);
    } finally {
      setLoadingDrives(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function follow(j: Job) {
    const discId = j.discId ?? "";
    return watchJob(j.id, (u) => {
      setJob(u);
      if (u.status === "success") {
        toast.success(simulate ? "Test burn finished. No disc was written." : "Burn complete. Enjoy the disc!");
        load(discId);
        refresh();
      } else if (u.status === "failed") {
        toast.error(u.error ?? "Burn failed");
        load(discId);
      } else if (u.status === "cancelled") {
        toast.info("Burn cancelled");
        load(discId);
      }
    });
  }

  // pick up a burn that is still running (e.g. after a page reload)
  useEffect(() => {
    if (!disc) return;
    let stop: (() => void) | undefined;
    api.jobs().then((js) => {
      const j = js.find((x) => x.kind === "burn" && x.discId === disc.id && (x.status === "running" || x.status === "queued"));
      if (j) {
        setJob(j);
        stop = follow(j);
      }
    }).catch(() => undefined);
    return () => stop?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disc?.id]);

  const cap = useMemo(() => (disc ? computeCapacity(disc, byId) : null), [disc, byId]);
  if (!disc || !cap) return null;

  const burn = async () => {
    await flush();
    try {
      const j = await api.burn(disc.id, { drive, speed, verify, eject, simulate });
      setJob(j);
      setShowLog(false);
      follow(j);
    } catch (e) {
      toast.error(e);
    }
  };

  const exportFolder = async () => {
    await flush();
    try {
      const j = await api.prepare(disc.id);
      setExportJob(j);
      const stop = watchJob(j.id, (u) => {
        setExportJob(u);
        if (u.status === "success") {
          stop();
          const a = document.createElement("a");
          a.href = api.exportZipUrl(disc.id, disc.mode);
          a.click();
          setTimeout(() => setExportJob(null), 1500);
        } else if (u.status === "failed" || u.status === "cancelled") {
          stop();
          toast.error(u.error ?? "Export failed");
          setExportJob(null);
        }
      });
    } catch (e) {
      toast.error(e);
    }
  };

  const running = job && (job.status === "running" || job.status === "queued");
  const sel = drives?.drives.find((d) => d.id === drive);
  const exportOnly = drives?.burner === "export-only";
  const mediaOk = !!sel && sel.media.present !== false && sel.media.blank !== false && sel.media.kind !== "DVD";
  const canBurn = !!drives && !exportOnly && cap.fits && !!drive && (mediaOk || simulate) && !running && !drives.busy;
  const stageIdx = job ? STAGES.findIndex((s) => s.id === job.stage) : -1;
  const trackInfo = job?.detail && typeof job.detail.track === "number" ? `Track ${job.detail.track} of ${job.detail.of}` : null;

  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        {/* what is being burned */}
        <div className="flex items-center gap-4 rounded-xl border border-line bg-panel p-4">
          {disc.thumbUrl ? <img src={disc.thumbUrl} alt="" className="h-20 w-20 rounded shadow-lg" /> : <DiscIcon className="h-16 w-16 text-faint" />}
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xl">{disc.title}</div>
            <div className="text-sm text-muted">
              {disc.mode === "audio" ? "Audio CD" : `MP3 CD · ${disc.mp3Bitrate} kbps`} · {disc.tracks.length} tracks ·{" "}
              {disc.mode === "audio" ? `${fmtMs(cap.usedMs)} of ${fmtMs(cap.limitMs)}` : `${Math.round(cap.usedBytes / 1048576)} of ${Math.round(cap.limitBytes / 1048576)} MB`}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {cap.fits ? <Badge tone="good">Fits</Badge> : <Badge tone="bad">Doesn't fit</Badge>}
              {disc.leveling !== "off" && <Badge tone="teal">Leveled · {disc.targetLoudness} LUFS</Badge>}
              {disc.continuousMix && <Badge>Gapless</Badge>}
              {disc.art ? <Badge tone="good">Cover designed</Badge> : <Badge>No cover yet</Badge>}
            </div>
          </div>
        </div>
        {!cap.fits && (
          <div className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm">
            {cap.problems.map((p) => <div key={p}>{p}</div>)}
            <Link to={`/disc/${disc.id}`} className="mt-1 inline-block text-burn2 underline">Back to the playlist</Link>
          </div>
        )}

        {/* burn progress */}
        {job && (
          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="mb-3 flex items-center gap-3">
              <DiscIcon className="h-8 w-8 text-burn" spinning={!!running} />
              <div className="flex-1">
                <div className="font-semibold">
                  {job.status === "success" ? (simulate ? "Test burn finished" : "Burn complete") : job.status === "failed" ? "Burn failed" : job.status === "cancelled" ? "Cancelled" : trackInfo ?? job.message}
                </div>
                <div className="text-xs text-muted">{job.status === "failed" ? job.error : job.message}</div>
              </div>
              {running && job.cancellable && (
                <Button variant="danger" size="sm" onClick={() => api.cancelJob(job.id).catch(toast.error)}>Cancel</Button>
              )}
            </div>
            <ProgressBar value={job.status === "success" ? 1 : job.progress} tone={job.status === "failed" ? "bad" : job.status === "success" ? "good" : "burn"} striped={!!running} />
            <ol className="mt-3 flex flex-wrap gap-x-1 gap-y-1 text-[11px]">
              {STAGES.filter((s) => s.id !== "verify" || verify).map((s) => {
                const i = STAGES.findIndex((x) => x.id === s.id);
                const done = job.status === "success" || i < stageIdx;
                const now = i === stageIdx && running;
                return (
                  <li key={s.id} className={`rounded-full border px-2 py-0.5 ${now ? "border-burn text-text" : done ? "border-good/40 text-good" : "border-line text-faint"}`}>
                    {done ? "✓ " : ""}{s.label}
                  </li>
                );
              })}
            </ol>
            {typeof job.detail?.mb === "number" && running && (
              <div className="mt-2 font-mono text-[11px] text-faint">{String(job.detail.mb)} / {String(job.detail.mbTotal)} MB {job.detail.status ? `· ${String(job.detail.status)}` : ""}</div>
            )}
            {running && <div className="mt-3 text-xs text-warn">Keep the computer awake and don't move it until the burn finishes. Spindle stops the system from sleeping while it burns.</div>}
            {job.logTail.length > 0 && (
              <div className="mt-3">
                <button className="text-xs text-muted hover:text-text" onClick={() => setShowLog(!showLog)}>{showLog ? "Hide" : "Show"} burner log</button>
                {showLog && <pre className="mt-1 max-h-56 overflow-auto rounded bg-ink p-2 font-mono text-[10px] leading-snug text-muted">{job.logTail.join("\n")}</pre>}
              </div>
            )}
            {job.status === "success" && (
              <div className="mt-3 flex gap-2">
                <Link to={`/disc/${disc.id}/art`}><Button size="sm">Print the cover</Button></Link>
                <Button size="sm" variant="ghost" onClick={() => setJob(null)}>Burn another copy</Button>
              </div>
            )}
          </div>
        )}

        {/* drive & options */}
        <div className="rounded-xl border border-line bg-panel p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="font-semibold">Burner</div>
            <Button size="sm" variant="ghost" onClick={refresh} disabled={loadingDrives}>{loadingDrives ? "Checking…" : "↻ Refresh"}</Button>
          </div>
          {!drives ? (
            <div className="text-sm text-muted">Looking for drives…</div>
          ) : exportOnly ? (
            <div className="space-y-2 text-sm">
              <div className="text-muted">No burning software found, so Spindle can't burn directly on this computer.</div>
              <div className="rounded bg-ink p-2 font-mono text-xs">{INSTALL_HINT[platform()]}</div>
              <div className="text-muted">You can still export a burn-ready folder (WAV + CUE + CD-Text, or MP3s) and burn it with any app.</div>
            </div>
          ) : drives.drives.length === 0 ? (
            <div className="text-sm text-muted">No CD burner found. Plug in a USB burner and press Refresh. ({drives.burner})</div>
          ) : (
            <div className="space-y-3">
              {drives.drives.map((d) => (
                <label key={d.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${drive === d.id ? "border-burn bg-ink" : "border-line"}`}>
                  <input type="radio" name="drive" className="accent-[var(--color-burn)]" checked={drive === d.id} onChange={() => setDrive(d.id)} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{d.name}</div>
                    <div className="truncate font-mono text-[11px] text-faint">{d.id}{d.media.message ? ` · ${d.media.message}` : ""}</div>
                  </div>
                  {mediaBadge(d)}
                </label>
              ))}
              {sel?.media.kind === "CD-RW" && <div className="text-xs text-warn">This is a CD-RW. Many car stereos and older players can't read rewritable discs; a CD-R is safer.</div>}
              {sel?.media.present === false && <div className="text-xs text-warn">Insert a blank CD-R, then press Refresh.</div>}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1">
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted">Speed</span>
                  <select className="field text-sm" value={speed} onChange={(e) => setSpeed(parseInt(e.target.value))}>
                    {SPEEDS.map((s) => <option key={s} value={s}>{s}×{s === 16 ? " (recommended)" : ""}</option>)}
                  </select>
                </label>
                <Toggle checked={verify} onChange={setVerify} label="Verify after burning" title={disc.mode === "audio" ? "Reads the disc's table of contents back and compares every track length" : "Checks every file's checksum on the disc"} />
                <Toggle checked={eject} onChange={setEject} label="Eject when done" />
                {drives.simulate && <Toggle checked={simulate} onChange={setSimulate} label="Test burn only" title="The laser stays off: checks everything works without using a disc" />}
              </div>
              <div className="text-xs text-faint">
                Slower speeds give discs that play in more (especially older) players. {drives.cdText ? "CD-Text (disc and track names) will be written." : disc.mode === "audio" ? "This burner can't write CD-Text: players will show track numbers only." : ""}
              </div>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!exportOnly && (
              <Button variant="primary" onClick={burn} disabled={!canBurn} className="px-6">
                {running ? "Burning…" : simulate ? "Start test burn" : "Burn disc"}
              </Button>
            )}
            <Button onClick={exportFolder} disabled={!!exportJob || !cap.fits || !disc.tracks.length}>
              {exportJob ? `Preparing… ${exportJob.progress != null ? Math.round(exportJob.progress * 100) + "%" : ""}` : "Export burn-ready folder (.zip)"}
            </Button>
          </div>
          {exportJob && <div className="mt-2"><ProgressBar value={exportJob.progress} tone="teal" /></div>}
        </div>
      </div>

      {/* history */}
      <aside className="space-y-3">
        <div className="rounded-xl border border-line bg-panel p-4">
          <div className="mb-2 font-semibold">Burn history</div>
          {disc.burns.length === 0 ? (
            <div className="text-sm text-faint">Not burned yet.</div>
          ) : (
            <ul className="space-y-2">
              {disc.burns.map((b) => (
                <li key={b.id} className="flex items-start gap-2 text-sm">
                  <span className={b.result === "success" ? "text-good" : b.result === "cancelled" ? "text-warn" : "text-bad"}>{b.result === "success" ? "●" : "○"}</span>
                  <div className="min-w-0">
                    <div>{fmtDate(b.at)}</div>
                    <div className="truncate text-xs text-faint">
                      {[
                        ({ simulate: "Test burn", mp3: "MP3 CD", export: "Exported burn folder" } as Record<string, string>)[b.kind] ?? "Audio CD",
                        b.speed,
                        b.result,
                        b.verified ? "verified" : "",
                      ].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-xl border border-line bg-panel p-4 text-xs leading-relaxed text-muted">
          <div className="mb-1 font-semibold text-text">Good burns</div>
          Use quality CD-R (not RW) discs, burn at 16× or slower, and let the disc cool for a minute before playing. Everything is converted before the laser starts, so the drive never waits for data.
        </div>
      </aside>
    </div>
  );
}
