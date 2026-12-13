"""A pretend drive for demos and tests (SPINDLE_SIMULATE_BURNER=1). Nothing is written."""

from __future__ import annotations

import asyncio

from ..audio.prepare import Prepared
from .base import BurnOptions, BurnResult, Drive, MediaStatus, Progress


class SimulatedBurner:
    name = "simulated"
    supports_cdtext = True
    supports_simulate = True

    def __init__(self, seconds_per_track: float = 0.4):
        self.spt = seconds_per_track

    async def list_drives(self) -> list[Drive]:
        return [Drive(id="sim0", name="Simulated USB burner (nothing is written)", vendor="Spindle", model="SIM-1")]

    async def media_status(self, drive: str) -> MediaStatus:
        return MediaStatus(present=True, blank=True, kind="CD-R", capacity_frames=80 * 60 * 75,
                           write_speeds=[4, 8, 16, 24, 48], message="Blank CD-R (simulated)")

    async def _sleep(self, s: float, cancel: asyncio.Event) -> None:
        try:
            await asyncio.wait_for(cancel.wait(), s)
        except TimeoutError:
            return
        from ..proc import Cancelled
        raise Cancelled()

    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        n = max(1, len(p.files))
        progress(stage="leadin", message="Writing lead-in")
        await self._sleep(self.spt, cancel)
        for i in range(n):
            progress(stage="write", message=f"Writing track {i + 1} of {n}", track=i + 1, of=n, progress=i / n)
            for k in range(4):
                await self._sleep(self.spt / 4, cancel)
                progress(stage="write", progress=(i + (k + 1) / 4) / n)
        progress(stage="finishing", message="Finishing (writing lead-out)")
        await self._sleep(self.spt, cancel)
        if o.verify:
            progress(stage="verify", message="Verifying: reading the disc back", progress=0)
            await self._sleep(self.spt * 2, cancel)
        return BurnResult(True, verified=o.verify, message="Simulated burn complete", log="simulated")

    burn_data = burn_audio
