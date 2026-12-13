"""Database tables. JSON columns hold the nested parts of a disc (tracks, art)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class SourceFile(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    path: str = Field(index=True, unique=True)
    hash: str = Field(index=True)
    size_bytes: int = 0
    mtime: float = 0.0
    format: str  # flac | mp3 | m4a | wav | ogg | aiff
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
    art_path: str | None = None
    tags_edited: bool = False
    duplicate_of: str | None = None
    uploaded: bool = False
    missing: bool = False
    added_at: str = Field(default_factory=now_iso)


class Disc(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    title: str = "Untitled Disc"
    subtitle: str | None = None
    performer: str = "Various Artists"
    mode: str = "audio"  # audio | mp3
    disc_capacity: int = 80  # minutes
    mp3_bitrate: int = 320
    leveling: str = "off"  # off | track | album
    target_loudness: float = -14.0
    continuous_mix: bool = False
    notes: str | None = None
    tracks: list[dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON))
    art: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON))
    has_thumb: bool = False
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)


class BurnRecord(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    disc_id: str = Field(index=True, foreign_key="disc.id", ondelete="CASCADE")
    at: str = Field(default_factory=now_iso)
    kind: str = "audio"  # audio | mp3 | export | simulate
    drive: str = ""
    speed: str = ""
    verified: bool = False
    result: str = "success"  # success | failed | cancelled
    log: str | None = None


class LoudnessMeasure(SQLModel, table=True):
    key: str = Field(primary_key=True)  # source hash + trim window
    input_i: float
    input_tp: float
    input_lra: float
    input_thresh: float
    measured_at: str = Field(default_factory=now_iso)


class Setting(SQLModel, table=True):
    key: str = Field(primary_key=True)
    value: str
