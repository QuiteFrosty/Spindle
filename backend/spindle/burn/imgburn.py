"""ImgBurn burner for Windows (spec 12). Progress is read from ImgBurn's log file."""

from __future__ import annotations

import asyncio
import json
import re
import tempfile
from pathlib import Path

from .. import tools
from ..audio.prepare import Prepared
from ..proc import run
from .base import BurnOptions, BurnResult, Drive, MediaStatus, Progress, WindowsAwake

PS_DRIVES = (
    "Get-CimInstance Win32_CDROMDrive | "
    "Select-Object Drive,Name,MediaLoaded,MediaType | ConvertTo-Json -Compress"
)


def parse_ps_drives(text: str) -> list[dict]:
    text = text.strip()
    if not text:
        return []
    try:
        data = json.loads(text[text.find("[") if text.startswith("[") else text.find("{"):])
    except ValueError:
        return []
    return data if isinstance(data, list) else [data]


class LogProgress:
    def __init__(self, progress: Progress):
        self.progress = progress
        self.ok = False
        self.failed: str | None = None

    def __call__(self, line: str) -> None:
        if m := re.search(r"Writing Track (\d+) of (\d+)", line):
            t, n = int(m.group(1)), int(m.group(2))
            self.progress(stage="write", message=f"Writing track {t} of {n}", progress=(t - 1) / n, track=t, of=n)
        elif "Writing Sectors" in line or "Writing Session" in line:
            self.progress(stage="write", message="Writing")
        elif "Writing Lead-In" in line or "Performing OPC" in line:
            self.progress(stage="leadin", message="Writing lead-in")
        elif "Synchronising Cache" in line or "Closing Track" in line or "Closing Session" in line:
            self.progress(stage="finishing", message="Finishing")
        elif "Verifying" in line:
            self.progress(stage="verify", message="Verifying")
        elif "Operation Successfully Completed" in line:
            self.ok = True
        elif "Operation Failed" in line or "Operation Aborted" in line:
            self.failed = line.strip()


class ImgBurnBurner:
    name = "imgburn"
    supports_cdtext = True
    supports_simulate = True

    def __init__(self, path: str | None = None):
        self.exe = path or tools.imgburn() or "ImgBurn.exe"

    async def list_drives(self) -> list[Drive]:
        res = await run(["powershell", "-NoProfile", "-Command", PS_DRIVES])
        return [
            Drive(id=d.get("Drive") or "", name=d.get("Name") or d.get("Drive") or "CD drive")
            for d in parse_ps_drives(res.output) if d.get("Drive")
        ]

    async def media_status(self, drive: str) -> MediaStatus:
        res = await run(["powershell", "-NoProfile", "-Command", PS_DRIVES])
        for d in parse_ps_drives(res.output):
            if d.get("Drive") == drive:
                loaded = bool(d.get("MediaLoaded"))
                return MediaStatus(present=loaded, blank=None,
                                   message="" if loaded else "No disc in the drive",
                                   kind="unknown")
        return MediaStatus(present=None, message="Drive not found")

    async def _run_with_log(self, args: list[str], progress: Progress, cancel: asyncio.Event) -> tuple[int, str, LogProgress]:
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "imgburn.log"
            lp = LogProgress(progress)
            task = asyncio.create_task(run([self.exe, *args, "/LOG", str(log_path)], cancel=cancel))
            pos = 0
            while not task.done():
                await asyncio.sleep(0.5)
                if log_path.exists():
                    with log_path.open("r", errors="replace") as fh:
                        fh.seek(pos)
                        chunk = fh.read()
                        pos = fh.tell()
                    for line in chunk.splitlines():
                        lp(line)
            res = await task
            text = log_path.read_text(errors="replace") if log_path.exists() else res.output
            for line in text[pos:].splitlines() if pos < len(text) else []:
                lp(line)
            return res.returncode, text, lp

    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        assert p.cue
        args = ["/MODE", "WRITE", "/SRC", str(p.cue), "/DEST", o.drive, "/SPEED", f"{o.speed}x",
                "/VERIFY", "YES" if o.verify and not o.simulate else "NO",
                "/EJECT", "YES" if o.eject else "NO", "/TESTMODE", "YES" if o.simulate else "NO",
                "/START", "/CLOSESUCCESS", "/NOIMAGEDETAILS"]
        progress(stage="leadin", message="Starting ImgBurn")
        with WindowsAwake():
            code, log, lp = await self._run_with_log(args, progress, cancel)
        if code != 0 or lp.failed or not lp.ok:
            return BurnResult(False, message=lp.failed or f"ImgBurn exited with code {code}", log=log)
        return BurnResult(True, verified=o.verify and not o.simulate, message="Burn complete", log=log)

    async def burn_data(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        staging = p.dir / ".imgburn-src"
        staging.mkdir(exist_ok=True)
        args = ["/MODE", "BUILD", "/BUILDMODE", "DEVICE", "/DEST", o.drive,
                "/FILESYSTEM", "ISO9660 + Joliet", "/VOLUMELABEL", p.volume_label,
                "/SPEED", f"{o.speed}x", "/VERIFY", "YES" if o.verify and not o.simulate else "NO",
                "/EJECT", "YES" if o.eject else "NO", "/TESTMODE", "YES" if o.simulate else "NO",
                "/START", "/CLOSESUCCESS", "/NOIMAGEDETAILS", "/ROOTFOLDER", "YES"]
        srcs = [str(f) for f in p.files]
        if (p.dir / "playlist.m3u").exists():
            srcs.append(str(p.dir / "playlist.m3u"))
        args[2:2] = ["/SRC", "|".join(srcs)]
        progress(stage="leadin", message="Starting ImgBurn")
        with WindowsAwake():
            code, log, lp = await self._run_with_log(args, progress, cancel)
        if code != 0 or lp.failed or not lp.ok:
            return BurnResult(False, message=lp.failed or f"ImgBurn exited with code {code}", log=log)
        return BurnResult(True, verified=o.verify and not o.simulate, message="Burn complete", log=log)
