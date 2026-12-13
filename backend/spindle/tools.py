"""Find external programs (ffmpeg, cdrdao, xorriso, ImgBurn, drutil)."""

from __future__ import annotations

import functools
import os
import shutil
import subprocess
import sys
from pathlib import Path


from . import config


@functools.cache
def which(name: str) -> str | None:
    # Programs bundled with the packaged app (a known-good FFmpeg) win over the system PATH.
    for d in config.bundled_bin_dirs():
        found = shutil.which(name, path=str(d))
        if found:
            return found
    return shutil.which(name)


def ffmpeg() -> str:
    p = os.environ.get("SPINDLE_FFMPEG") or which("ffmpeg")
    if not p:
        raise RuntimeError("FFmpeg was not found. Install it (brew/apt/winget install ffmpeg).")
    return p


def ffprobe() -> str | None:
    return os.environ.get("SPINDLE_FFPROBE") or which("ffprobe")


@functools.cache
def ffmpeg_has_soxr() -> bool:
    try:
        out = subprocess.run([ffmpeg(), "-hide_banner", "-buildconf"], capture_output=True, text=True, timeout=10)
        return "--enable-libsoxr" in out.stdout
    except Exception:
        return False


@functools.cache
def ffmpeg_has_lame() -> bool:
    try:
        out = subprocess.run([ffmpeg(), "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=10)
        return "libmp3lame" in out.stdout
    except Exception:
        return False


def imgburn() -> str | None:
    env = os.environ.get("SPINDLE_IMGBURN")
    if env and Path(env).exists():
        return env
    if sys.platform != "win32":
        return None
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")):
        if base:
            p = Path(base) / "ImgBurn" / "ImgBurn.exe"
            if p.exists():
                return str(p)
    return None


def summary() -> dict:
    ff = None
    try:
        ff = ffmpeg()
    except RuntimeError:
        pass
    return {
        "platform": sys.platform,
        "ffmpeg": ff,
        "soxr": bool(ff) and ffmpeg_has_soxr(),
        "lame": bool(ff) and ffmpeg_has_lame(),
        "cdrdao": which("cdrdao"),
        "xorriso": which("xorriso"),
        "drutil": which("drutil"),
        "imgburn": imgburn(),
    }
