"""cdrdao burner for macOS and Linux: Disc-At-Once with CD-Text (spec 12).

Data (MP3) discs are written with xorriso when it is installed."""

from __future__ import annotations

import asyncio
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

from .. import tools
from ..audio.prepare import Prepared
from ..proc import run
from .base import BurnOptions, BurnResult, Drive, MediaStatus, Progress, keep_awake

SCAN_RE = re.compile(r"^(?P<dev>\S+?)\s*:?\s+(?P<vendor>[^,]+),\s*(?P<product>[^,]+),\s*(?P<rev>\S+)")
MSF_RE = re.compile(r"(\d+):(\d{1,2}):(\d{1,2})")


def _is_device(dev: str) -> bool:
    return (
        dev.startswith("/dev/")
        or bool(re.fullmatch(r"\d+,\d+,\d+", dev))
        or "Services" in dev  # macOS IOCompactDiscServices / IODVDServices
        or dev.upper().startswith(("ATA:", "ATAPI:"))
    )


def parse_scanbus(text: str) -> list[Drive]:
    drives = []
    for line in text.splitlines():
        m = SCAN_RE.match(line.strip())
        if not m or not _is_device(m.group("dev")):
            continue
        vendor, model = m.group("vendor").strip(), m.group("product").strip()
        drives.append(Drive(id=m.group("dev"), name=f"{vendor} {model}".strip(), vendor=vendor, model=model))
    return drives


def _msf_frames(s: str) -> int | None:
    m = MSF_RE.search(s)
    if not m:
        return None
    return (int(m.group(1)) * 60 + int(m.group(2))) * 75 + int(m.group(3))


def parse_disk_info(text: str) -> MediaStatus:
    st = MediaStatus()
    low = text.lower()
    if "not ready" in low or "no disk" in low or "medium not present" in low or "no medium" in low:
        return MediaStatus(present=False, message="No disc in the drive")
    fields: dict[str, str] = {}
    for line in text.splitlines():
        if ":" in line:
            k, _, v = line.partition(":")
            fields[k.strip().lower()] = v.strip()
    if not fields:
        return MediaStatus(present=None, message=text.strip()[-200:])
    st.present = True
    cdrw = fields.get("cd-rw", "n/a")
    atip = fields.get("disc type (atip)", "")
    if cdrw == "yes" or atip.startswith("CD-RW"):
        st.kind = "CD-RW"
    elif cdrw == "no" or atip.startswith("CD-R"):
        st.kind = "CD-R"
    empty = fields.get("cd-r empty", "n/a")
    st.blank = True if empty == "yes" else False if empty == "no" else None
    cap = fields.get("total capacity", "")
    if cap and cap != "n/a":
        st.capacity_frames = _msf_frames(cap)
    speeds = fields.get("write speeds", "")
    st.write_speeds = sorted({int(x) for x in re.findall(r"(\d+)X", speeds)})
    if not st.write_speeds:
        rec = re.findall(r"(\d+)X", fields.get("recording speed", ""))
        if len(rec) == 2:
            lo, hi = int(rec[0]), int(rec[1])
            st.write_speeds = [s for s in (4, 8, 10, 12, 16, 20, 24, 32, 40, 48, 52) if lo <= s <= hi]
    return st


def parse_toc_lengths(toc_text: str) -> list[int]:
    """Track lengths (frames, including pre-gaps) from a TOC written by `cdrdao read-toc`."""
    tracks: list[int] = []
    cur: int | None = None
    for raw in toc_text.splitlines():
        line = raw.split("//")[0].strip()
        if line.startswith("TRACK "):
            if cur is not None:
                tracks.append(cur)
            cur = 0
        elif cur is not None and (line.startswith(("FILE ", "AUDIOFILE ", "SILENCE ", "ZERO ", "DATAFILE "))):
            msfs = MSF_RE.findall(line.rsplit('"', 1)[-1] if '"' in line else line)
            if msfs:
                m, s, f = msfs[-1]
                cur += (int(m) * 60 + int(s)) * 75 + int(f)
    if cur is not None:
        tracks.append(cur)
    return tracks


class WriteProgress:
    """Turns cdrdao's output into the stages shown in the UI."""

    def __init__(self, progress: Progress, total_tracks: int):
        self.progress = progress
        self.total_tracks = total_tracks
        self.track = 0
        self.errors: list[str] = []
        self.success = False

    def __call__(self, line: str) -> None:
        if m := re.search(r"Wrote (\d+) of (\d+) MB", line):
            done, total = int(m.group(1)), max(1, int(m.group(2)))
            msg = f"Writing track {self.track} of {self.total_tracks}" if self.track else "Writing"
            self.progress(stage="write", message=None, progress=done / total, mb=done, mbTotal=total, status=msg)
        elif m := re.search(r"Writing track (\d+)", line):
            self.track = int(m.group(1))
            self.progress(stage="write", message=f"Writing track {self.track} of {self.total_tracks}",
                          track=self.track, of=self.total_tracks)
        elif "Starting write" in line or "power calibration" in line:
            self.progress(stage="leadin", message="Writing lead-in")
        elif "Flushing cache" in line:
            self.progress(stage="finishing", message="Finishing (writing lead-out)")
        elif "finished successfully" in line:
            self.success = True
        elif line.startswith("ERROR"):
            self.errors.append(line)


class CdrdaoBurner:
    name = "cdrdao"
    supports_cdtext = True
    supports_simulate = True

    def __init__(self, path: str | None = None):
        self.bin = path or tools.which("cdrdao") or "cdrdao"
        self.driver = os.environ.get("SPINDLE_CDRDAO_DRIVER", "generic-mmc-raw")

    async def list_drives(self) -> list[Drive]:
        res = await run([self.bin, "scanbus"])
        drives = parse_scanbus(res.output)
        if not drives and sys.platform.startswith("linux"):
            for dev in sorted(Path("/dev").glob("sr[0-9]*")):
                model_f = Path(f"/sys/block/{dev.name}/device/model")
                vendor_f = Path(f"/sys/block/{dev.name}/device/vendor")
                model = model_f.read_text().strip() if model_f.exists() else ""
                vendor = vendor_f.read_text().strip() if vendor_f.exists() else ""
                drives.append(Drive(str(dev), f"{vendor} {model}".strip() or dev.name, vendor, model))
        return drives

    async def media_status(self, drive: str) -> MediaStatus:
        res = await run([self.bin, "disk-info", "--device", drive])
        return parse_disk_info(res.output)

    async def burn_audio(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        assert p.toc
        cmd = "simulate" if o.simulate else "write"
        argv = [self.bin, cmd, "--device", o.drive, "--driver", self.driver, "--speed", str(o.speed), "-n"]
        if o.eject and not o.verify and not o.simulate:
            argv.append("--eject")
        argv.append(p.toc.name)
        wp = WriteProgress(progress, len(p.files))
        progress(stage="leadin", message="Starting the burner")
        res = await run(keep_awake(argv), on_line=wp, cwd=str(p.dir), cancel=cancel)
        if res.returncode != 0 or not wp.success:
            msg = wp.errors[-1] if wp.errors else f"cdrdao exited with code {res.returncode}"
            return BurnResult(False, message=msg, log=res.output)
        verified = False
        log = res.output
        if o.verify and not o.simulate:
            progress(stage="verify", message="Verifying: reading the disc back")
            ok, vmsg, vlog = await self.verify_audio(p, o.drive, cancel)
            log += "\n" + vlog
            if not ok:
                return BurnResult(False, message=vmsg, log=log)
            verified = True
        if o.eject and (o.verify or o.simulate):
            await self.eject(o.drive)
        return BurnResult(True, verified=verified, message="Burn complete", log=log)

    async def verify_audio(self, p: Prepared, drive: str, cancel: asyncio.Event) -> tuple[bool, str, str]:
        """Read the disc's table of contents back and compare track count and lengths."""
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "readback.toc"
            res = await run([self.bin, "read-toc", "--device", drive, "--fast-toc", str(out)], cancel=cancel)
            if res.returncode != 0 or not out.exists():
                return False, "Could not read the disc back", res.output
            lengths = parse_toc_lengths(out.read_text(errors="replace"))
        expected = [f + g for f, g in zip(p.track_frames, p.pregaps, strict=True)]
        if len(lengths) != len(expected):
            return False, f"Verify failed: disc has {len(lengths)} tracks, expected {len(expected)}", res.output
        if abs(sum(lengths) - sum(expected)) > 150 + 2 * len(expected):
            return False, "Verify failed: the disc length does not match", res.output
        return True, "Verified", res.output

    async def eject(self, drive: str) -> None:
        if sys.platform == "darwin" and tools.which("drutil"):
            await run(["drutil", "eject"])
        elif tools.which("eject"):
            await run(["eject", drive])

    async def burn_data(self, p: Prepared, o: BurnOptions, progress: Progress, cancel: asyncio.Event) -> BurnResult:
        xorriso = tools.which("xorriso")
        if not xorriso:
            return BurnResult(False, message="Burning MP3 discs needs xorriso (brew/apt install xorriso)")
        argv = [xorriso, "-abort_on", "FAILURE", "-outdev", o.drive, "-speed", f"{o.speed}c",
                "-volid", p.volume_label, "-joliet", "on", "-md5", "on"]
        if o.simulate:
            argv += ["-dummy", "on"]
        for f in p.files:
            argv += ["-map", str(f), "/" + f.name]
        m3u = p.dir / "playlist.m3u"
        if m3u.exists():
            argv += ["-map", str(m3u), "/playlist.m3u"]
        argv += ["-commit"]
        if o.verify and not o.simulate:
            argv += ["-check_md5", "FAILURE", "--"]
        if o.eject:
            argv += ["-eject", "all"]

        def on_line(line: str) -> None:
            if m := re.search(r"Writing:\s+\S+\s+(\d+(?:\.\d+)?)%", line):
                progress(stage="write", progress=float(m.group(1)) / 100, status="Writing files")
            elif "Starting to write" in line or "Beginning to write" in line:
                progress(stage="write", message="Writing files")
            elif "MD5" in line and "check" in line.lower():
                progress(stage="verify", message="Verifying checksums")
            elif "Closing track" in line or "Closing session" in line:
                progress(stage="finishing", message="Closing the disc")

        progress(stage="leadin", message="Starting the burner")
        res = await run(keep_awake(argv), on_line=on_line, cancel=cancel)
        if res.returncode != 0:
            fails = [ln for ln in res.output.splitlines() if "FAILURE" in ln or "SORRY" in ln]
            return BurnResult(False, message=fails[-1] if fails else "xorriso failed", log=res.output)
        return BurnResult(True, verified=o.verify and not o.simulate, message="Burn complete", log=res.output)


def available() -> bool:
    return bool(shutil.which("cdrdao"))
