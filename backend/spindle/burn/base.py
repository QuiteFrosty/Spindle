"""The Burner protocol (spec 12, "Burn engine design") and shared helpers."""

from __future__ import annotations

import asyncio
import ctypes
import shutil
import sys
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass, field
from typing import Protocol

from ..audio.prepare import Prepared


@dataclass
class Drive:
    id: str  # device path / drive letter / drutil index
    name: str
    vendor: str = ""
    model: str = ""

    def to_json(self) -> dict:
        return asdict(self)


@dataclass
class MediaStatus:
    present: bool | None = None  # None = cannot tell
    blank: bool | None = None
    kind: str = "unknown"  # CD-R | CD-RW | DVD | unknown
    capacity_frames: int | None = None
    write_speeds: list[int] = field(default_factory=list)
    message: str = ""

    def to_json(self) -> dict:
        return {
            "present": self.present,
            "blank": self.blank,
            "kind": self.kind,
            "capacityFrames": self.capacity_frames,
            "writeSpeeds": self.write_speeds,
            "message": self.message,
        }


@dataclass
class BurnOptions:
    drive: str
    speed: int = 16
    verify: bool = False
    eject: bool = True
    simulate: bool = False  # laser-off test run where the burner supports it


@dataclass
class BurnResult:
    ok: bool
    verified: bool = False
    message: str = ""
    log: str = ""


Progress = Callable[..., None]


class Burner(Protocol):
    name: str
    supports_cdtext: bool
    supports_simulate: bool

    async def list_drives(self) -> list[Drive]: ...
    async def media_status(self, drive: str) -> MediaStatus: ...
    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult: ...
    async def burn_data(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult: ...


def keep_awake(argv: Sequence[str]) -> list[str]:
    """Stop the computer sleeping while the burner runs (spec 12, safety checks)."""
    if sys.platform.startswith("linux") and shutil.which("systemd-inhibit"):
        return ["systemd-inhibit", "--what=sleep:idle", "--who=Spindle", "--why=Burning a CD", *argv]
    if sys.platform == "darwin" and shutil.which("caffeinate"):
        return ["caffeinate", "-i", *argv]
    return list(argv)


class WindowsAwake:
    """SetThreadExecutionState keeps Windows awake for the duration of a burn."""

    def __enter__(self):
        if sys.platform == "win32":
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)  # type: ignore[attr-defined]
        return self

    def __exit__(self, *exc):
        if sys.platform == "win32":
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)  # type: ignore[attr-defined]
        return False
