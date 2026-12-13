"""Loudness measurement: FFmpeg loudnorm, first pass (spec 11.1)."""

from __future__ import annotations

import asyncio
import json
import math
import re

from .. import tools
from ..proc import run


def trim_filter(trim_start_ms: int, trim_end_ms: int, duration_ms: int) -> list[str]:
    if not trim_start_ms and not trim_end_ms:
        return []
    start = trim_start_ms / 1000
    end = max(start + 0.1, (duration_ms - trim_end_ms) / 1000)
    return [f"atrim=start={start:.3f}:end={end:.3f}", "asetpts=PTS-STARTPTS"]


def _num(v) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return -70.0
    return f if math.isfinite(f) else -70.0


def parse_loudnorm(output: str) -> dict[str, float]:
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", output, re.S)
    if not m:
        raise RuntimeError("FFmpeg did not report loudness values")
    data = json.loads(m.group(0))
    return {
        "input_i": _num(data.get("input_i")),
        "input_tp": _num(data.get("input_tp")),
        "input_lra": max(0.0, _num(data.get("input_lra"))),
        "input_thresh": _num(data.get("input_thresh")),
    }


async def measure(
    path: str, trim_start_ms: int, trim_end_ms: int, duration_ms: int, cancel: asyncio.Event | None = None
) -> dict[str, float]:
    filters = trim_filter(trim_start_ms, trim_end_ms, duration_ms)
    filters.append("loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json")
    argv = [tools.ffmpeg(), "-hide_banner", "-nostats", "-i", path, "-vn", "-sn", "-dn",
            "-af", ",".join(filters), "-f", "null", "-"]
    res = await run(argv, cancel=cancel)
    if res.returncode != 0:
        raise RuntimeError(f"Loudness analysis failed: {res.output[-400:]}")
    return parse_loudnorm(res.output)
