"""Paths and runtime settings for the Spindle backend."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def data_dir() -> Path:
    """Root folder for the database, uploaded audio/art, caches and burn output."""
    return Path(os.environ.get("SPINDLE_DATA", REPO_ROOT / "data")).expanduser().resolve()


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
    return Path(os.environ.get("SPINDLE_FRONTEND", REPO_ROOT / "frontend" / "dist"))


def simulate_burner() -> bool:
    return os.environ.get("SPINDLE_SIMULATE_BURNER", "").lower() in {"1", "true", "yes"}


def burner_override() -> str | None:
    return os.environ.get("SPINDLE_BURNER") or None
