"""Paths and runtime settings for the Spindle backend."""

from __future__ import annotations

import os
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# True inside the packaged app (PyInstaller); files bundled with it live in BUNDLE_DIR.
FROZEN = bool(getattr(sys, "frozen", False))
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", REPO_ROOT))


def user_data_dir() -> Path:
    """Where the packaged app keeps its data: the usual per-user place on each system."""
    if sys.platform == "win32":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "Spindle"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Spindle"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "spindle"


def data_dir() -> Path:
    """Root folder for the database, uploaded audio/art, caches and burn output."""
    default = user_data_dir() if FROZEN else REPO_ROOT / "data"
    return Path(os.environ.get("SPINDLE_DATA", default)).expanduser().resolve()


def sub(name: str) -> Path:
    p = data_dir() / name
    p.mkdir(parents=True, exist_ok=True)
    return p


def library_dir() -> Path:  # files uploaded through the browser
    return sub("library")


def art_dir() -> Path:  # images uploaded in the Art Studio
    return sub("art")


def cache_dir() -> Path:  # embedded album art, waveform peaks, preview transcodes
    return sub("cache")


def out_dir() -> Path:  # prepared burn folders
    return sub("out")


def thumbs_dir() -> Path:  # cover thumbnails for the Shelf
    return sub("thumbs")


def frontend_dist() -> Path:
    default = BUNDLE_DIR / "frontend" if FROZEN else REPO_ROOT / "frontend" / "dist"
    return Path(os.environ.get("SPINDLE_FRONTEND", default))


def bundled_bin_dirs() -> list[Path]:
    """Folders holding programs shipped with the app (FFmpeg), searched before PATH."""
    dirs = [BUNDLE_DIR / "bin"]
    if FROZEN:
        dirs.append(Path(sys.executable).resolve().parent / "bin")
    return [d for d in dirs if d.is_dir()]


def simulate_burner() -> bool:
    return os.environ.get("SPINDLE_SIMULATE_BURNER", "").lower() in {"1", "true", "yes"}


def burner_override() -> str | None:
    return os.environ.get("SPINDLE_BURNER") or None
