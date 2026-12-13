"""Waveform peaks and browser-playable previews for the playlist editor."""

from __future__ import annotations

import array
import json
import subprocess
from pathlib import Path

from .. import config, tools
from ..models import SourceFile

PEAK_RATE = 4000  # Hz, mono, enough for a waveform overview
BROWSER_SAFE = {"mp3", "flac", "wav", "ogg"}


def peaks(sf: SourceFile, buckets: int = 1600) -> dict:
    buckets = max(100, min(8000, buckets))
    cache = config.cache_dir() / "peaks"
    cache.mkdir(exist_ok=True)
    cp = cache / f"{sf.hash}-{buckets}.json"
    if cp.exists():
        return json.loads(cp.read_text())
    out = subprocess.run(
        [tools.ffmpeg(), "-hide_banner", "-nostats", "-i", sf.path, "-vn", "-ac", "1",
         "-ar", str(PEAK_RATE), "-f", "s16le", "-c:a", "pcm_s16le", "-"],
        capture_output=True, timeout=300,
    )
    samples = array.array("h")
    samples.frombytes(out.stdout[: len(out.stdout) - len(out.stdout) % 2])
    n = len(samples)
    data: list[float] = []
    if n:
        step = max(1, n // buckets)
        for i in range(0, n, step):
            chunk = samples[i : i + step]
            data.append(round(max(abs(max(chunk)), abs(min(chunk))) / 32768, 4))
    result = {"durationMs": sf.duration_ms, "peaks": data}
    cp.write_text(json.dumps(result))
    return result


def needs_transcode(sf: SourceFile) -> bool:
    if sf.format in BROWSER_SAFE:
        return False
    if sf.format == "m4a" and not sf.lossless:
        return False  # AAC plays everywhere
    return True  # AIFF, ALAC


def preview_path(sf: SourceFile) -> Path:
    if not needs_transcode(sf):
        return Path(sf.path)
    cache = config.cache_dir() / "preview"
    cache.mkdir(exist_ok=True)
    p = cache / f"{sf.hash}.mp3"
    if not p.exists():
        tmp = p.with_suffix(".part.mp3")
        subprocess.run(
            [tools.ffmpeg(), "-hide_banner", "-nostats", "-y", "-i", sf.path, "-vn",
             "-c:a", "libmp3lame", "-b:a", "192k", str(tmp)],
            capture_output=True, timeout=600, check=True,
        )
        tmp.replace(p)
    return p
