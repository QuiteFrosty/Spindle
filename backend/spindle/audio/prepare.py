"""Build a burn-ready folder.

Audio CD:  NN.wav (44.1 kHz / 16-bit / stereo, sector aligned) + disc.toc + disc.cue
MP3 CD:    "NN - Artist - Title.mp3" files with ID3v2.3 + ID3v1 tags + playlist.m3u

Everything is rendered before any burning starts, so a slow conversion can
never starve the burner (buffer underrun).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import shutil
import unicodedata
import wave
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from mutagen.id3 import APIC, ID3, TALB, TIT2, TPE1, TPE2, TRCK, TXXX, ID3NoHeaderError

from .. import config
from ..burn.toc_cue import TRANSLITERATE, TocTrack, write_cue, write_toc
from ..models import SourceFile
from . import analyze, capacity, leveling, render

SECTOR = 2352  # bytes of audio in one CD frame (588 stereo 16-bit samples)


class PrepareError(Exception):
    pass


@dataclass
class Prepared:
    disc_id: str
    mode: str
    dir: Path
    files: list[Path] = field(default_factory=list)
    toc: Path | None = None
    cue: Path | None = None
    total_frames: int = 0
    track_frames: list[int] = field(default_factory=list)
    pregaps: list[int] = field(default_factory=list)
    volume_label: str = "SPINDLE"
    gains: list[float | None] = field(default_factory=list)

    def to_json(self) -> dict:
        return {
            "discId": self.disc_id,
            "mode": self.mode,
            "dir": str(self.dir),
            "files": [p.name for p in self.files],
            "toc": self.toc.name if self.toc else None,
            "cue": self.cue.name if self.cue else None,
            "totalFrames": self.total_frames,
            "trackFrames": self.track_frames,
            "pregaps": self.pregaps,
            "volumeLabel": self.volume_label,
            "gains": self.gains,
        }

    @classmethod
    def from_json(cls, d: dict, root: Path) -> Prepared:
        return cls(
            disc_id=d["discId"], mode=d["mode"], dir=root,
            files=[root / f for f in d["files"]],
            toc=root / d["toc"] if d.get("toc") else None,
            cue=root / d["cue"] if d.get("cue") else None,
            total_frames=d.get("totalFrames", 0), track_frames=d.get("trackFrames", []),
            pregaps=d.get("pregaps", []), volume_label=d.get("volumeLabel", "SPINDLE"),
            gains=d.get("gains", []),
        )


ProgressFn = Callable[..., None]


def track_title(t: dict, s: SourceFile) -> str:
    return t.get("titleOverride") or s.title or Path(s.path).stem


def track_artist(t: dict, s: SourceFile) -> str:
    return t.get("artistOverride") or s.artist or "Unknown Artist"


def ascii_fold(s: str) -> str:
    """Closest plain-ASCII spelling: "Björk Ø — Café" -> "Bjork O - Cafe"."""
    s = unicodedata.normalize("NFKD", s.translate(TRANSLITERATE)).encode("ascii", "ignore").decode()
    return re.sub(r"\s{2,}", " ", s).strip()


def mp3_filename(n: int, artist: str, title: str) -> str:
    """`01 - Artist - Title.mp3`: ASCII only, no characters players dislike, < 64 chars."""
    def clean(s: str) -> str:
        s = ascii_fold(s)
        s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", s)
        s = re.sub(r"[^A-Za-z0-9 ._()&,'!+-]", "", s)
        return re.sub(r"\s+", " ", s).strip(" .") or "Untitled"
    base = f"{n:02d} - {clean(artist)} - {clean(title)}"
    if len(base) > 59:
        base = base[:59].rstrip(" .-")
    return base + ".mp3"


def volume_label(title: str) -> str:
    s = re.sub(r"[^A-Z0-9]+", "_", ascii_fold(title).upper()).strip("_")
    return (s or "SPINDLE")[:16]


def signature(disc: dict, sources: dict[str, SourceFile]) -> str:
    keys = ("mode", "mp3Bitrate", "leveling", "targetLoudness", "continuousMix", "title", "performer")
    payload = {k: disc.get(k) for k in keys}
    payload["tracks"] = [
        {**{k: v for k, v in t.items() if k not in ("gainDb", "position")}, "hash": sources[t["sourceId"]].hash}
        for t in disc["tracks"]
    ]
    payload["v"] = 3
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def output_dir(disc_id: str, mode: str) -> Path:
    return config.out_dir() / disc_id / mode


def load_prepared(disc_id: str, mode: str, sig: str | None = None) -> Prepared | None:
    root = output_dir(disc_id, mode)
    manifest = root / "spindle-prepared.json"
    if not manifest.exists():
        return None
    data = json.loads(manifest.read_text())
    if sig and data.get("signature") != sig:
        return None
    p = Prepared.from_json(data["prepared"], root)
    if not all(f.exists() for f in p.files):
        return None
    return p


async def measure_all(
    session_measures: Callable[[str], dict | None],
    store_measure: Callable[[str, dict], None],
    disc: dict, sources: dict[str, SourceFile], progress: ProgressFn, cancel: asyncio.Event,
) -> list[dict]:
    tracks = disc["tracks"]
    results: list[dict | None] = [None] * len(tracks)
    sem = asyncio.Semaphore(max(1, min(4, os.cpu_count() or 2)))
    done = 0

    async def one(i: int, t: dict):
        nonlocal done
        s = sources[t["sourceId"]]
        key = f"{s.hash}:{t['trimStartMs']}:{t['trimEndMs']}"
        m = session_measures(key)
        if m is None:
            async with sem:
                m = await analyze.measure(s.path, t["trimStartMs"], t["trimEndMs"], s.duration_ms, cancel)
            store_measure(key, m)
        results[i] = m
        done += 1
        progress(stage="analyze", message=f"Measured loudness: {track_title(t, s)}",
                 progress=done / len(tracks), track=done, of=len(tracks))

    await asyncio.gather(*(one(i, t) for i, t in enumerate(tracks)))
    return [r for r in results if r is not None]


async def prepare(
    disc: dict,
    sources: dict[str, SourceFile],
    measures: tuple[Callable[[str], dict | None], Callable[[str, dict], None]],
    progress: ProgressFn,
    cancel: asyncio.Event,
    thumb: Path | None = None,
) -> Prepared:
    mode = disc["mode"]
    tracks = disc["tracks"]
    if not tracks:
        raise PrepareError("The disc has no tracks.")
    src_json = {sid: {"durationMs": s.duration_ms, "format": s.format, "sizeBytes": s.size_bytes}
                for sid, s in sources.items()}
    cap = capacity.compute(disc, src_json)
    if not cap.fits:
        raise PrepareError("; ".join(cap.problems) or "The playlist does not fit on the disc.")
    for t in tracks:
        if not Path(sources[t["sourceId"]].path).exists():
            raise PrepareError(f"File not found: {sources[t['sourceId']].path}")

    sig = signature(disc, sources)
    cached = load_prepared(disc["id"], mode, sig)
    if cached:
        progress(stage="prepare", message="Burn files are already up to date", progress=1.0)
        return cached

    root = output_dir(disc["id"], mode)
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True)
    work = root / ".work"
    work.mkdir()

    gains: list[leveling.Gain | None] = [None] * len(tracks)
    if disc["leveling"] != "off":
        ms = await measure_all(measures[0], measures[1], disc, sources, progress, cancel)
        durations = [capacity.effective_ms(t, sources[t["sourceId"]].duration_ms) for t in tracks]
        gains = list(leveling.compute(disc["leveling"], float(disc["targetLoudness"]), ms, durations))

    try:
        if mode == "audio":
            prepared = await _prepare_audio(disc, sources, gains, root, work, progress, cancel)
        else:
            prepared = await _prepare_mp3(disc, sources, gains, root, work, progress, cancel, thumb)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    prepared.gains = [g.gain_db if g else None for g in gains]
    (root / "spindle-prepared.json").write_text(
        json.dumps({"signature": sig, "prepared": prepared.to_json()}, indent=2)
    )
    progress(stage="prepare", message="Burn files ready", progress=1.0)
    return prepared


async def _render_all(items, worker, progress: ProgressFn, label: str):
    sem = asyncio.Semaphore(max(1, min(4, os.cpu_count() or 2)))
    done = 0
    total = len(items)

    async def one(item):
        nonlocal done
        async with sem:
            await worker(item)
        done += 1
        progress(stage="prepare", message=f"{label} {done} of {total}", progress=done / total, track=done, of=total)

    await asyncio.gather(*(one(it) for it in items))


async def _prepare_audio(disc, sources, gains, root: Path, work: Path, progress, cancel) -> Prepared:
    tracks = disc["tracks"]
    continuous = bool(disc["continuousMix"])
    pcm_paths = [work / f"{i + 1:02d}.pcm" for i in range(len(tracks))]

    async def worker(i: int):
        t = tracks[i]
        s = sources[t["sourceId"]]
        f = render.build_filters(t, s.duration_ms, gains[i], cd=True)
        await render.render_pcm(s.path, str(pcm_paths[i]), f, cancel)

    progress(stage="prepare", message="Converting to CD audio", progress=0.0)
    await _render_all(list(range(len(tracks))), worker, progress, "Converted track")

    # Sector alignment. When the next track follows with no gap, leftover samples
    # are carried into it (truly gapless); otherwise the track is padded with silence.
    pregaps = [capacity.ms_to_frames(capacity.gap_ms(i, t, continuous)) for i, t in enumerate(tracks)]
    carry = b""
    files: list[Path] = []
    frames: list[int] = []
    toc_tracks: list[TocTrack] = []
    for i, t in enumerate(tracks):
        data = carry + pcm_paths[i].read_bytes()
        carry = b""
        last = i == len(tracks) - 1
        rem = len(data) % SECTOR
        if rem:
            if not last and pregaps[i + 1] == 0:
                carry = data[len(data) - rem:]
                data = data[: len(data) - rem]
            else:
                data += b"\x00" * (SECTOR - rem)
        wav = root / f"{i + 1:02d}.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(44100)
            w.writeframes(data)
        files.append(wav)
        frames.append(len(data) // SECTOR)
        s = sources[t["sourceId"]]
        toc_tracks.append(TocTrack(wav.name, track_title(t, s), track_artist(t, s), pregaps[i]))
        pcm_paths[i].unlink()

    toc = root / "disc.toc"
    cue = root / "disc.cue"
    toc.write_text(write_toc(disc["title"], disc["performer"], toc_tracks), encoding="latin-1")
    cue.write_text(write_cue(disc["title"], disc["performer"], toc_tracks), encoding="latin-1", newline="")
    _write_tracklist(root, disc, sources, frames, pregaps)
    (root / "README-BURN.txt").write_text(BURN_README_AUDIO.format(title=disc["title"]))
    return Prepared(disc["id"], "audio", root, files, toc, cue, sum(frames) + sum(pregaps), frames, pregaps,
                    volume_label(disc["title"]))


async def _prepare_mp3(disc, sources, gains, root: Path, work: Path, progress, cancel, thumb) -> Prepared:
    tracks = disc["tracks"]
    bitrate = int(disc["mp3Bitrate"])
    n = len(tracks)
    names: list[Path] = []
    used = set()
    for i, t in enumerate(tracks):
        s = sources[t["sourceId"]]
        name = mp3_filename(i + 1, track_artist(t, s), track_title(t, s))
        while name.lower() in used:
            name = name[:-4] + "_.mp3"
        used.add(name.lower())
        names.append(root / name)
    cover = thumb.read_bytes() if thumb and thumb.exists() else None

    async def worker(i: int):
        t = tracks[i]
        s = sources[t["sourceId"]]
        dest = names[i]
        src_json = {"format": s.format}
        if capacity.mp3_can_copy(t, src_json):
            # Never re-encode an MP3 just to level it: copy and tag the gain instead.
            await asyncio.to_thread(shutil.copyfile, s.path, dest)
        else:
            f = render.build_filters(t, s.duration_ms, gains[i], cd=False)
            await render.render_mp3(s.path, str(dest), f, bitrate, cancel)
        await asyncio.to_thread(
            _tag_mp3, dest, track_title(t, s), track_artist(t, s), disc, i + 1, n,
            gains[i].gain_db if gains[i] and capacity.mp3_can_copy(t, src_json) else None, cover,
        )

    progress(stage="prepare", message="Preparing MP3 files", progress=0.0)
    await _render_all(list(range(n)), worker, progress, "Prepared file")
    m3u = ["#EXTM3U"]
    for i, t in enumerate(tracks):
        s = sources[t["sourceId"]]
        secs = capacity.effective_ms(t, s.duration_ms) // 1000
        m3u += [f"#EXTINF:{secs},{ascii_fold(track_artist(t, s))} - {ascii_fold(track_title(t, s))}", names[i].name]
    (root / "playlist.m3u").write_text("\r\n".join(m3u) + "\r\n", encoding="latin-1", errors="replace")
    (root / "README-BURN.txt").write_text(BURN_README_MP3.format(title=disc["title"]))
    return Prepared(disc["id"], "mp3", root, names, volume_label=volume_label(disc["title"]))


def _tag_mp3(path: Path, title: str, artist: str, disc: dict, n: int, total: int,
             replaygain: float | None, cover: bytes | None) -> None:
    try:
        tags = ID3(path)
        tags.delete(path)
    except ID3NoHeaderError:
        pass
    tags = ID3()
    tags.add(TIT2(encoding=1, text=title))
    tags.add(TPE1(encoding=1, text=artist))
    tags.add(TALB(encoding=1, text=disc["title"]))
    tags.add(TPE2(encoding=1, text=disc["performer"]))
    tags.add(TRCK(encoding=1, text=f"{n}/{total}"))
    if replaygain is not None:
        tags.add(TXXX(encoding=1, desc="REPLAYGAIN_TRACK_GAIN", text=f"{replaygain:+.2f} dB"))
    if cover:
        tags.add(APIC(encoding=0, mime="image/png", type=3, desc="Cover", data=cover))
    tags.save(path, v2_version=3, v1=2)


def _write_tracklist(root: Path, disc: dict, sources, frames: list[int], pregaps: list[int]) -> None:
    lines = [disc["title"], disc["performer"], ""]
    for i, t in enumerate(disc["tracks"]):
        s = sources[t["sourceId"]]
        secs = frames[i] // 75
        lines.append(f"{i + 1:02d}. {track_artist(t, s)} - {track_title(t, s)}  ({secs // 60}:{secs % 60:02d})")
    total = (sum(frames) + sum(pregaps)) // 75
    lines += ["", f"Total: {total // 60}:{total % 60:02d}"]
    (root / "tracklist.txt").write_text("\n".join(lines) + "\n")


BURN_README_AUDIO = """{title} - burn-ready Audio CD folder (made with Spindle)

Use a CD-R (not CD-RW) and burn in Disc-At-Once (DAO/SAO) mode.

Windows (ImgBurn): Mode > Write, source = disc.cue. CD-Text is included.
macOS / Linux (cdrdao): cdrdao write --driver generic-mmc-raw --speed 16 --eject disc.toc
Linux (Brasero / K3b): open disc.cue as an image to burn.
Apple Music / iTunes: make a playlist of the NN.wav files in order and choose
  File > Burn Playlist to Disc, format "Audio CD", gap "None" (no CD-Text).
"""

BURN_README_MP3 = """{title} - burn-ready MP3 data disc folder (made with Spindle)

Burn the MP3 files to a CD-R as a data disc (ISO 9660 + Joliet), all in the
top-level folder. Players play them in file-name order (01, 02, ...).

Windows (ImgBurn): Mode > Build, add this folder's files, file system ISO9660 + Joliet.
macOS: drutil burn <this folder>, or Finder > Burn.
Linux: xorriso -as cdrecord -v dev=/dev/sr0 disc.iso  (after xorriso -as mkisofs -J -R -o disc.iso .)
"""
