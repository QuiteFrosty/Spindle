"""Volume leveling (spec 5.2 / 11).

* off   - no change.
* track - every song is moved to the target loudness (equally loud songs).
* album - the whole disc is measured as one programme and every song gets the
          SAME gain, so quiet songs stay quiet relative to loud ones while the
          disc as a whole lands on the target.

In both modes the change is a single, linear gain per track (like FFmpeg's
loudnorm with linear=true). Where that gain would push a peak above the
true-peak ceiling, a transparent look-ahead limiter catches only those peaks,
instead of loudnorm's fallback to dynamic compression, which squashes the song.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

MAX_GAIN_DB = 20.0
TRUE_PEAK_DB = -1.0


@dataclass
class Gain:
    gain_db: float
    limit: bool  # a peak limiter is needed after the gain


def disc_loudness(measures: list[dict], durations_ms: list[int]) -> float:
    """Duration-weighted energy average of track loudness (programme loudness)."""
    total = sum(durations_ms) or 1
    energy = sum(d * 10 ** (m["input_i"] / 10) for m, d in zip(measures, durations_ms, strict=True))
    return 10 * math.log10(energy / total) if energy > 0 else -70.0


def compute(
    mode: str, target: float, measures: list[dict], durations_ms: list[int], ceiling: float = TRUE_PEAK_DB
) -> list[Gain]:
    if mode == "off" or not measures:
        return [Gain(0.0, False) for _ in measures]
    if mode == "album":
        g = target - disc_loudness(measures, durations_ms)
        gains = [g] * len(measures)
    else:
        gains = [target - m["input_i"] if m["input_i"] > -70 else 0.0 for m in measures]
    out = []
    for g, m in zip(gains, measures, strict=True):
        g = max(-MAX_GAIN_DB, min(MAX_GAIN_DB, g))
        out.append(Gain(round(g, 2), m["input_tp"] + g > ceiling))
    return out
