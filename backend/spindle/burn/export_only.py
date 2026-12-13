"""No burner found: Spindle prepares a burn-ready folder for another program."""

from __future__ import annotations

import asyncio

from ..audio.prepare import Prepared
from .base import BurnOptions, BurnResult, Drive, MediaStatus, Progress


class ExportOnly:
    name = "export-only"
    supports_cdtext = True
    supports_simulate = False

    async def list_drives(self) -> list[Drive]:
        return []

    async def media_status(self, drive: str) -> MediaStatus:
        return MediaStatus(present=None, message="No burner available")

    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        return BurnResult(False, message="No burner found. Use Export to get a burn-ready folder.")

    burn_data = burn_audio
