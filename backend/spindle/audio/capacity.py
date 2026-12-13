"""How much of the disc a playlist uses (spec section 11, "Checking whether it fits")."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

FRAMES_PER_SECOND = 75  # one CD frame (sector) = 1/75 s = 588 stereo samples
FIRST_PREGAP_MS = 2000
MAX_TRACKS = 99
MIN_TRACK_MS = 4000
SAFETY_MS = 3000  # 80:00 disc -> 79:57 usable
MP3_LIMIT_BYTES = 695 * 1024 * 1024
FS_OVERHEAD = 1.02


@dataclass
class Capacity:
    mode: str
    used_ms: int
    limit_ms: int
    used_bytes: int
    limit_bytes: int
    track_count: int
    max_tracks: int
    fits: bool
    problems: list[str] = field(default_factory=list)
    tracks: list[dict[str, Any]] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        d = asdict(self)
        return {
            "mode": d["mode"],
            "usedMs": d["used_ms"],
            "limitMs": d["limit_ms"],
            "usedBytes": d["used_bytes"],
            "limitBytes": d["limit_bytes"],
            "trackCount": d["track_count"],
            "maxTracks": d["max_tracks"],
            "fits": d["fits"],
            "problems": d["problems"],
            "tracks": d["tracks"],
        }


def effective_ms(track: dict[str, Any], source_duration_ms: int) -> int:
    return max(0, source_duration_ms - int(track.get("trimStartMs") or 0) - int(track.get("trimEndMs") or 0))


def gap_ms(index: int, track: dict[str, Any], continuous: bool) -> int:
    if index == 0:
        return FIRST_PREGAP_MS
    if continuous:
        return 0
    return max(0, min(2000, int(track.get("gapBeforeMs") or 0)))


def mp3_can_copy(track: dict[str, Any], source: dict[str, Any]) -> bool:
    """MP3 sources are copied untouched unless they need trimming or fades."""
    return source.get("format") == "mp3" and not any(
        int(track.get(k) or 0) for k in ("trimStartMs", "trimEndMs", "fadeInMs", "fadeOutMs")
    )


def compute(disc: dict[str, Any], sources: dict[str, dict[str, Any]]) -> Capacity:
    """`disc` uses API field names; `sources` maps sourceId -> source JSON."""
    mode = disc.get("mode", "audio")
    tracks = disc.get("tracks") or []
    continuous = bool(disc.get("continuousMix"))
    problems: list[str] = []
    per_track = []
    used_ms = 0
    used_bytes = 0
    bitrate = int(disc.get("mp3Bitrate") or 320)

    for i, t in enumerate(tracks):
        src = sources.get(t["sourceId"])
        if src is None:
            problems.append(f"Track {i + 1}: source file is missing from the library")
            per_track.append({"id": t.get("id"), "ms": 0, "bytes": 0})
            continue
        ms = effective_ms(t, int(src.get("durationMs") or 0))
        if mode == "audio":
            g = gap_ms(i, t, continuous)
            used_ms += ms + g
            if ms < MIN_TRACK_MS:
                problems.append(f"Track {i + 1} is shorter than 4 seconds (CD minimum)")
            per_track.append({"id": t.get("id"), "ms": ms, "gapMs": g, "bytes": 0})
        else:
            used_ms += ms
            if mp3_can_copy(t, src) and src.get("sizeBytes"):
                b = int(src["sizeBytes"])
            else:
                b = int(bitrate * 1000 / 8 * ms / 1000)
            used_bytes += b
            per_track.append({"id": t.get("id"), "ms": ms, "bytes": b})

    if mode == "audio":
        limit_ms = int(disc.get("discCapacity") or 80) * 60_000 - SAFETY_MS
        if len(tracks) > MAX_TRACKS:
            problems.append(f"{len(tracks)} tracks: an audio CD holds at most {MAX_TRACKS}")
        fits = used_ms <= limit_ms and len(tracks) <= MAX_TRACKS
        if used_ms > limit_ms:
            problems.append("The playlist is longer than the disc")
        if not tracks:
            used_ms = 0
        return Capacity(mode, used_ms, limit_ms, 0, 0, len(tracks), MAX_TRACKS, fits and not _hard(problems), problems, per_track)

    used_bytes = int(used_bytes * FS_OVERHEAD)
    fits = used_bytes <= MP3_LIMIT_BYTES
    if not fits:
        problems.append("The MP3 files are larger than the disc")
    return Capacity(mode, used_ms, 0, used_bytes, MP3_LIMIT_BYTES, len(tracks), 0, fits and not _hard(problems), problems, per_track)


def _hard(problems: list[str]) -> bool:
    return any("missing" in p or "shorter than 4" in p for p in problems)


def ms_to_frames(ms: int) -> int:
    return round(ms * FRAMES_PER_SECOND / 1000)


def msf(frames: int) -> str:
    m, rem = divmod(frames, FRAMES_PER_SECOND * 60)
    s, f = divmod(rem, FRAMES_PER_SECOND)
    return f"{m:02d}:{s:02d}:{f:02d}"
