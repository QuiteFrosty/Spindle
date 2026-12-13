"""Convert between database rows (snake_case) and the API's camelCase JSON."""

from __future__ import annotations

from typing import Any

from .models import BurnRecord, Disc, SourceFile, new_id

TRACK_DEFAULTS: dict[str, Any] = {
    "titleOverride": None,
    "artistOverride": None,
    "trimStartMs": 0,
    "trimEndMs": 0,  # milliseconds cut from the END of the file (0 = play to the end)
    "fadeInMs": 0,
    "fadeOutMs": 0,
    "gapBeforeMs": 2000,
    "gainDb": None,
}


def source_json(s: SourceFile) -> dict[str, Any]:
    return {
        "id": s.id,
        "path": s.path,
        "hash": s.hash,
        "sizeBytes": s.size_bytes,
        "format": s.format,
        "codec": s.codec,
        "lossless": s.lossless,
        "sampleRate": s.sample_rate,
        "bitDepth": s.bit_depth,
        "bitrateKbps": s.bitrate_kbps,
        "channels": s.channels,
        "durationMs": s.duration_ms,
        "title": s.title,
        "artist": s.artist,
        "album": s.album,
        "albumArtist": s.album_artist,
        "trackNo": s.track_no,
        "year": s.year,
        "genre": s.genre,
        "hasArt": bool(s.art_path),
        "artUrl": f"/api/library/{s.id}/art" if s.art_path else None,
        "tagsEdited": s.tags_edited,
        "duplicateOf": s.duplicate_of,
        "uploaded": s.uploaded,
        "missing": s.missing,
        "addedAt": s.added_at,
    }


def normalize_track(t: dict[str, Any]) -> dict[str, Any]:
    out = {**TRACK_DEFAULTS, **{k: v for k, v in t.items() if k in TRACK_DEFAULTS}}
    out["id"] = t.get("id") or new_id()
    out["sourceId"] = t["sourceId"]
    for k in ("trimStartMs", "trimEndMs", "fadeInMs", "fadeOutMs", "gapBeforeMs"):
        out[k] = max(0, int(out[k] or 0))
    out["gapBeforeMs"] = min(out["gapBeforeMs"], 2000)
    for k in ("titleOverride", "artistOverride"):
        if isinstance(out[k], str) and not out[k].strip():
            out[k] = None
    return out


def normalize_tracks(tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = [normalize_track(t) for t in tracks]
    if out:
        out[0]["gapBeforeMs"] = 2000  # fixed by the CD standard
    return out


def burn_json(b: BurnRecord) -> dict[str, Any]:
    return {
        "id": b.id,
        "at": b.at,
        "kind": b.kind,
        "drive": b.drive,
        "speed": b.speed,
        "verified": b.verified,
        "result": b.result,
        "log": b.log,
    }


def disc_json(d: Disc, burns: list[BurnRecord] | None = None) -> dict[str, Any]:
    tracks = [{**t, "position": i + 1} for i, t in enumerate(d.tracks or [])]
    return {
        "id": d.id,
        "title": d.title,
        "subtitle": d.subtitle,
        "performer": d.performer,
        "mode": d.mode,
        "discCapacity": d.disc_capacity,
        "mp3Bitrate": d.mp3_bitrate,
        "leveling": d.leveling,
        "targetLoudness": d.target_loudness,
        "continuousMix": d.continuous_mix,
        "notes": d.notes,
        "tracks": tracks,
        "art": d.art,
        "thumbUrl": f"/api/discs/{d.id}/thumbnail?v={d.updated_at}" if d.has_thumb else None,
        "createdAt": d.created_at,
        "updatedAt": d.updated_at,
        "burns": [burn_json(b) for b in (burns or [])],
    }


# camelCase API field -> (column, validator)
def _choice(*allowed):
    def check(v):
        if v not in allowed:
            raise ValueError(f"must be one of {allowed}")
        return v

    return check


def _str(v):
    if v is None:
        return None
    return str(v)[:200]


DISC_FIELDS = {
    "title": ("title", lambda v: (str(v).strip() or "Untitled Disc")[:120]),
    "subtitle": ("subtitle", _str),
    "performer": ("performer", lambda v: (str(v).strip() or "Various Artists")[:120]),
    "mode": ("mode", _choice("audio", "mp3")),
    "discCapacity": ("disc_capacity", _choice(74, 80)),
    "mp3Bitrate": ("mp3_bitrate", _choice(192, 256, 320)),
    "leveling": ("leveling", _choice("off", "track", "album")),
    "targetLoudness": ("target_loudness", lambda v: max(-24.0, min(-6.0, float(v)))),
    "continuousMix": ("continuous_mix", bool),
    "notes": ("notes", lambda v: None if v is None else str(v)[:4000]),
    "art": ("art", lambda v: v),
}
