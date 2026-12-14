"""Read audio properties, tags and embedded art with mutagen (ffprobe as a fallback)."""

from __future__ import annotations

import base64
import json
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import mutagen
from mutagen.flac import Picture

from .. import tools

EXT_FORMAT = {
    ".flac": "flac",
    ".mp3": "mp3",
    ".m4a": "m4a",
    ".mp4": "m4a",
    ".aac": "m4a",
    ".alac": "m4a",
    ".wav": "wav",
    ".wave": "wav",
    ".ogg": "ogg",
    ".oga": "ogg",
    ".opus": "ogg",
    ".aif": "aiff",
    ".aiff": "aiff",
    ".aifc": "aiff",
}
LOSSLESS_FORMATS = {"flac", "wav", "aiff"}
FOLDER_ART = ("cover", "folder", "front", "album", "artwork")


@dataclass
class AudioInfo:
    format: str
    codec: str | None = None
    lossless: bool = False
    sample_rate: int = 44100
    bit_depth: int | None = None
    bitrate_kbps: int | None = None
    channels: int = 2
    duration_ms: int = 0
    title: str = ""
    artist: str = ""
    album: str | None = None
    album_artist: str | None = None
    track_no: int | None = None
    year: int | None = None
    genre: str | None = None
    art: tuple[bytes, str] | None = None  # (data, mime)
    extra: dict = field(default_factory=dict)


def is_audio(path: Path) -> bool:
    return path.suffix.lower() in EXT_FORMAT and not path.name.startswith("._")


def _first(tags, *keys) -> str | None:
    if not tags:
        return None
    for k in keys:
        try:
            v = tags.get(k)
        except (KeyError, ValueError):
            v = None
        if v:
            if isinstance(v, list):
                v = v[0]
            s = str(v).strip()
            if s:
                return s
    return None


def _int_prefix(s: str | None) -> int | None:
    if not s:
        return None
    m = re.match(r"\s*(\d+)", s)
    return int(m.group(1)) if m else None


def _guess_from_filename(path: Path) -> tuple[str, str]:
    stem = re.sub(r"^\d+\s*[-._)]\s*", "", path.stem).strip()
    if " - " in stem:
        artist, title = stem.split(" - ", 1)
        return artist.strip(), title.strip()
    return "", stem or path.stem


def _art_from_mutagen(f) -> tuple[bytes, str] | None:
    # FLAC
    pics = getattr(f, "pictures", None)
    if pics:
        pic = sorted(pics, key=lambda p: 0 if p.type == 3 else 1)[0]
        return pic.data, pic.mime or "image/jpeg"
    tags = getattr(f, "tags", None)
    if tags is None:
        return None
    # ID3 (MP3, WAV, AIFF)
    if hasattr(tags, "getall"):
        apics = tags.getall("APIC")
        if apics:
            apic = sorted(apics, key=lambda p: 0 if p.type == 3 else 1)[0]
            return apic.data, apic.mime or "image/jpeg"
    # MP4
    try:
        covr = tags.get("covr") if hasattr(tags, "get") else None
    except Exception:
        covr = None
    if covr:
        c = covr[0]
        mime = "image/png" if getattr(c, "imageformat", 13) == 14 else "image/jpeg"
        return bytes(c), mime
    # Ogg Vorbis / Opus
    try:
        blocks = tags.get("metadata_block_picture") if hasattr(tags, "get") else None
    except Exception:
        blocks = None
    if blocks:
        try:
            pic = Picture(base64.b64decode(blocks[0]))
            return pic.data, pic.mime or "image/jpeg"
        except Exception:
            return None
    return None


def _folder_art(path: Path) -> tuple[bytes, str] | None:
    try:
        for p in path.parent.iterdir():
            if p.suffix.lower() in {".jpg", ".jpeg", ".png"} and p.stem.lower() in FOLDER_ART:
                return p.read_bytes(), "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
    except OSError:
        return None
    return None


def _ffprobe(path: Path) -> dict | None:
    probe = tools.ffprobe()
    if not probe:
        return None
    try:
        out = subprocess.run(
            [probe, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(path)],
            capture_output=True, text=True, timeout=30,
        )
        return json.loads(out.stdout or "{}")
    except Exception:
        return None


def read(path: Path) -> AudioInfo:
    fmt = EXT_FORMAT[path.suffix.lower()]
    info = AudioInfo(format=fmt, lossless=fmt in LOSSLESS_FORMATS)
    try:
        f = mutagen.File(path)
    except Exception:
        f = None
    if f is not None and f.info is not None:
        i = f.info
        info.duration_ms = int(round((getattr(i, "length", 0) or 0) * 1000))
        info.sample_rate = int(getattr(i, "sample_rate", 0) or 44100)
        info.channels = int(getattr(i, "channels", 0) or 2)
        bps = getattr(i, "bits_per_sample", None)
        info.bit_depth = int(bps) if bps else None
        br = getattr(i, "bitrate", None)
        info.bitrate_kbps = int(round(br / 1000)) if br else None
        codec = getattr(i, "codec", None)
        info.codec = str(codec) if codec else (type(i).__name__.replace("Info", "").replace("Stream", "").lower() or fmt)
        if fmt == "m4a":
            info.lossless = str(codec or "").startswith("alac")
            if not info.lossless:
                info.bit_depth = None
        try:
            easy = mutagen.File(path, easy=True)
            tags = easy.tags if easy is not None else None
        except Exception:
            tags = None
        info.title = _first(tags, "title") or ""
        info.artist = _first(tags, "artist", "albumartist") or ""
        info.album = _first(tags, "album")
        info.album_artist = _first(tags, "albumartist")
        info.track_no = _int_prefix(_first(tags, "tracknumber"))
        info.year = _int_prefix(_first(tags, "date", "originaldate", "year"))
        info.genre = _first(tags, "genre")
        info.art = _art_from_mutagen(f)
    if info.duration_ms <= 0:
        probe = _ffprobe(path)
        if probe:
            stream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "audio"), {})
            fmt_ = probe.get("format", {})
            info.duration_ms = int(float(fmt_.get("duration") or stream.get("duration") or 0) * 1000)
            info.sample_rate = int(stream.get("sample_rate") or info.sample_rate)
            info.channels = int(stream.get("channels") or info.channels)
            info.codec = stream.get("codec_name") or info.codec
            if stream.get("bits_per_raw_sample"):
                info.bit_depth = int(stream["bits_per_raw_sample"])
            if fmt_.get("bit_rate") and not info.lossless:
                info.bitrate_kbps = int(int(fmt_["bit_rate"]) / 1000)
            t = {k.lower(): v for k, v in (fmt_.get("tags") or {}).items()}
            info.title = info.title or t.get("title", "")
            info.artist = info.artist or t.get("artist", "")
            info.album = info.album or t.get("album")
    if info.duration_ms <= 0:
        raise ValueError("No playable audio found. The file may be damaged or incomplete.")
    if info.lossless and fmt in {"flac", "wav", "aiff"} and info.bit_depth is None:
        info.bit_depth = 16
    if not info.title or not info.artist:
        artist, title = _guess_from_filename(path)
        info.title = info.title or title
        info.artist = info.artist or artist or "Unknown Artist"
    if info.art is None:
        info.art = _folder_art(path)
    return info
