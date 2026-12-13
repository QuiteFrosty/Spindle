"""Turn a source file into CD audio (spec 11.2) or an MP3 for a data disc."""

from __future__ import annotations

import asyncio

from .. import tools
from ..proc import run
from .analyze import trim_filter
from .leveling import TRUE_PEAK_DB, Gain


def build_filters(track: dict, duration_ms: int, gain: Gain | None, *, cd: bool) -> list[str]:
    trim_s, trim_e = int(track.get("trimStartMs") or 0), int(track.get("trimEndMs") or 0)
    eff_s = max(0.1, (duration_ms - trim_s - trim_e) / 1000)
    f = trim_filter(trim_s, trim_e, duration_ms)
    fi, fo = int(track.get("fadeInMs") or 0) / 1000, int(track.get("fadeOutMs") or 0) / 1000
    if fi > 0:
        f.append(f"afade=t=in:st=0:d={min(fi, eff_s):.3f}")
    if fo > 0:
        fo = min(fo, eff_s)
        f.append(f"afade=t=out:st={eff_s - fo:.3f}:d={fo:.3f}")
    if gain and abs(gain.gain_db) >= 0.01:
        f.append(f"volume={gain.gain_db:.2f}dB")
    if gain and gain.limit:
        lin = 10 ** (TRUE_PEAK_DB / 20)
        # level=0: no auto make-up gain; latency=1: keep samples aligned (gapless).
        f.append(f"alimiter=limit={lin:.4f}:attack=5:release=50:level=0:latency=1")
    if cd:
        if tools.ffmpeg_has_soxr():
            f.append("aresample=44100:resampler=soxr:osf=s16:dither_method=triangular")
        else:
            f.append("aresample=44100:osf=s16:dither_method=triangular")
    return f


async def render_pcm(src: str, dest: str, filters: list[str], cancel: asyncio.Event | None = None) -> None:
    """Raw 16-bit little-endian stereo 44.1 kHz PCM (wrapped in WAV after sector alignment)."""
    argv = [tools.ffmpeg(), "-hide_banner", "-nostats", "-y", "-i", src, "-vn", "-sn", "-dn",
            "-af", ",".join(filters), "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", "-f", "s16le", dest]
    res = await run(argv, cancel=cancel)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg could not convert {src}: {res.output[-500:]}")


async def render_mp3(
    src: str, dest: str, filters: list[str], bitrate: int, cancel: asyncio.Event | None = None
) -> None:
    argv = [tools.ffmpeg(), "-hide_banner", "-nostats", "-y", "-i", src, "-vn", "-sn", "-dn",
            "-map_metadata", "-1"]
    if filters:
        argv += ["-af", ",".join(filters)]
    argv += ["-ar", "44100", "-c:a", "libmp3lame", "-b:a", f"{bitrate}k",
             "-id3v2_version", "3", "-write_id3v1", "1", dest]
    res = await run(argv, cancel=cancel)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg could not encode {src}: {res.output[-500:]}")
