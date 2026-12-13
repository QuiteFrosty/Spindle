"""Pick a burner type for this computer (spec 12): cdrdao on macOS/Linux, ImgBurn on
Windows, drutil as the macOS no-install fallback, export-only when nothing is found."""

from __future__ import annotations

import sys

from .. import config, tools
from .base import Burner
from .cdrdao import CdrdaoBurner
from .drutil import DrutilBurner
from .export_only import ExportOnly
from .imgburn import ImgBurnBurner
from .simulated import SimulatedBurner


def get_burner() -> Burner:
    forced = config.burner_override()
    if config.simulate_burner() or forced == "simulated":
        return SimulatedBurner()
    if forced == "cdrdao":
        return CdrdaoBurner()
    if forced == "imgburn":
        return ImgBurnBurner()
    if forced == "drutil":
        return DrutilBurner()
    if forced == "export":
        return ExportOnly()
    if sys.platform == "win32" and tools.imgburn():
        return ImgBurnBurner()
    if sys.platform != "win32" and tools.which("cdrdao"):
        return CdrdaoBurner()
    if sys.platform == "darwin" and tools.which("drutil"):
        return DrutilBurner()
    return ExportOnly()
