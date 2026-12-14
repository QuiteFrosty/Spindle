"""TOC (cdrdao) and CUE (ImgBurn and most other burners) writers with CD-Text."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass

from ..audio.capacity import msf

CDTEXT_MAX = 80

# Letters that Unicode normalization doesn't break down into an ASCII letter plus accents.
TRANSLITERATE = str.maketrans({
    "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ß": "ss", "đ": "d", "Đ": "D",
    "ł": "l", "Ł": "L", "þ": "th", "Þ": "Th", "ð": "d", "Ð": "D", "ı": "i", "ħ": "h", "Ħ": "H",
    "‘": "'", "’": "'", "‚": "'", "“": '"', "”": '"', "„": '"', "«": '"', "»": '"',
    "–": "-", "—": "-", "…": "...", "×": "x",
})


def cdtext(s: str | None) -> str:
    """CD-Text is effectively ISO-8859-1 only: fold anything else to ASCII and
    drop characters that would break the TOC/CUE quoting."""
    s = (s or "").strip()
    out = []
    for ch in s:
        try:
            ch.encode("latin-1")
            out.append(ch)
        except UnicodeEncodeError:
            folded = unicodedata.normalize("NFKD", ch.translate(TRANSLITERATE)).encode("ascii", "ignore").decode()
            out.append(folded or ("'" if ch in "‘’" else '"' if ch in "“”" else "-" if ch in "–—" else ""))
    s = "".join(out).replace('"', "'").replace("\\", "/")
    s = "".join(c for c in s if c.isprintable())
    s = " ".join(s.split())  # characters that had no equivalent can leave double spaces
    return s[:CDTEXT_MAX] or " "


@dataclass
class TocTrack:
    file: str  # file name relative to the TOC/CUE
    title: str
    performer: str
    pregap_frames: int  # silence before the track (index 0); track 1 is always 150


def write_toc(title: str, performer: str, tracks: list[TocTrack]) -> str:
    lines = [
        "// Written by Spindle. Burn with: cdrdao write --driver generic-mmc-raw disc.toc",
        "CD_DA",
        "",
        "CD_TEXT {",
        "  LANGUAGE_MAP { 0 : EN }",
        "  LANGUAGE 0 {",
        f'    TITLE "{cdtext(title)}"',
        f'    PERFORMER "{cdtext(performer)}"',
        "  }",
        "}",
    ]
    for t in tracks:
        lines += [
            "",
            "TRACK AUDIO",
            "CD_TEXT {",
            "  LANGUAGE 0 {",
            f'    TITLE "{cdtext(t.title)}"',
            f'    PERFORMER "{cdtext(t.performer)}"',
            "  }",
            "}",
        ]
        if t.pregap_frames > 0:
            lines.append(f"PREGAP {msf(t.pregap_frames)}")
        lines.append(f'FILE "{t.file}" 0')
    return "\n".join(lines) + "\n"


def write_cue(title: str, performer: str, tracks: list[TocTrack]) -> str:
    lines = [
        'REM COMMENT "Spindle"',
        f'PERFORMER "{cdtext(performer)}"',
        f'TITLE "{cdtext(title)}"',
    ]
    for i, t in enumerate(tracks, start=1):
        lines += [
            f'FILE "{t.file}" WAVE',
            f"  TRACK {i:02d} AUDIO",
            f'    TITLE "{cdtext(t.title)}"',
            f'    PERFORMER "{cdtext(t.performer)}"',
        ]
        # Track 1's standard 2-second pregap is implied by the CUE format.
        if i > 1 and t.pregap_frames > 0:
            lines.append(f"    PREGAP {msf(t.pregap_frames)}")
        lines.append("    INDEX 01 00:00:00")
    return "\r\n".join(lines) + "\r\n"
