"""drutil burner: built into macOS, no install needed, but no CD-Text (spec 12)."""

from __future__ import annotations

import asyncio
import re
import shutil
import tempfile
from pathlib import Path

from ..audio.prepare import Prepared
from ..proc import run
from .base import BurnOptions, BurnResult, Drive, MediaStatus, Progress, keep_awake


def parse_list(text: str) -> list[Drive]:
    drives = []
    for line in text.splitlines():
        m = re.match(r"^\s*(\d+)\s+(.+?)\s{2,}(.+?)\s{2,}", line)
        if m:
            vendor, model = m.group(2).strip(), m.group(3).strip()
            drives.append(Drive(id=m.group(1), name=f"{vendor} {model}", vendor=vendor, model=model))
    return drives


def parse_status(text: str) -> MediaStatus:
    if "No Media Inserted" in text or "No media" in text:
        return MediaStatus(present=False, message="No disc in the drive")
    st = MediaStatus(present=True)
    if m := re.search(r"Type:\s*(\S+)", text):
        t = m.group(1)
        st.kind = "CD-RW" if t == "CD-RW" else "CD-R" if t == "CD-R" else "DVD" if t.startswith("DVD") else t
    if m := re.search(r"Writability:\s*(.+)", text):
        st.blank = "blank" in m.group(1)
    if m := re.search(r"Space Free:\s*(\d+):(\d+):(\d+)", text):
        st.capacity_frames = (int(m.group(1)) * 60 + int(m.group(2))) * 75 + int(m.group(3))
    return st


class DrutilBurner:
    name = "drutil"
    supports_cdtext = False
    supports_simulate = False

    async def list_drives(self) -> list[Drive]:
        res = await run(["drutil", "list"])
        drives = parse_list(res.output)
        return drives or [Drive(id="1", name="Built-in or USB burner")]

    async def media_status(self, drive: str) -> MediaStatus:
        res = await run(["drutil", "-drive", drive, "status"])
        return parse_status(res.output)

    async def _burn(self, folder: Path, audio: bool, o: BurnOptions, progress: Progress, cancel) -> BurnResult:
        argv = ["drutil", "-drive", o.drive, "burn"]
        if audio:
            argv.append("-audio")
        argv += ["-speed", str(o.speed), "-verify" if o.verify else "-noverify",
                 "-eject" if o.eject else "-mount", str(folder)]

        def on_line(line: str) -> None:
            if m := re.search(r"(\d{1,3})%", line):
                progress(stage="write", progress=int(m.group(1)) / 100, status="Writing")
            if "Verifying" in line:
                progress(stage="verify", message="Verifying")
            elif "Closing" in line or "Finishing" in line:
                progress(stage="finishing", message="Finishing")

        progress(stage="leadin", message="Starting drutil")
        res = await run(keep_awake(argv), on_line=on_line, cancel=cancel)
        ok = res.returncode == 0 and "failed" not in res.output.lower()
        return BurnResult(ok, verified=ok and o.verify, message="Burn complete" if ok else res.output[-300:], log=res.output)

    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        with tempfile.TemporaryDirectory() as tmp:
            for f in p.files:  # drutil burns every audio file in the folder, in name order
                try:
                    (Path(tmp) / f.name).hardlink_to(f)
                except OSError:
                    shutil.copyfile(f, Path(tmp) / f.name)
            return await self._burn(Path(tmp), True, o, progress, cancel)

    async def burn_data(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / p.volume_label
            root.mkdir()
            for f in [*p.files, p.dir / "playlist.m3u"]:
                if f.exists():
                    shutil.copyfile(f, root / f.name)
            return await self._burn(root, False, o, progress, cancel)
