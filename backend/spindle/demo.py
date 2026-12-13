"""Generate a small library of synthesized, tagged audio files with embedded art.

    python -m spindle.demo ~/Music/SpindleDemo            # 20 tracks, 2-5 minutes each
    python -m spindle.demo /tmp/lib --count 6 --seconds 8   # tiny set for tests

The music is simple generated chords: it exists only so every part of Spindle
(formats, quality badges, leveling, capacity, art) can be tried without real files.
"""

from __future__ import annotations

import argparse
import io
import random
import subprocess
from pathlib import Path

from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC, ID3, TALB, TDRC, TIT2, TPE1, TRCK
from mutagen.mp4 import MP4, MP4Cover
from PIL import Image, ImageDraw, ImageFilter

from . import tools

ARTISTS = ["Halcyon Static", "Marrow & Vale", "The Night Ferries", "Ola Brandt", "Cassette Weather",
           "Juniper Coast", "Low Orbit Choir", "Fennick", "Paper Lanterns", "Sundial Youth"]
WORDS = ["Neon", "Harbor", "Glass", "Midnight", "Coastline", "Static", "Velvet", "Mile", "Marker",
         "Overpass", "Ember", "Signal", "Tidal", "Lantern", "Satellite", "Gravel", "Polaroid", "Highway",
         "Orchard", "Echo", "Driftwood", "Afterglow", "Radio", "Summer"]
ALBUMS = ["Longwave", "Rearview", "Small Hours", "Saltwater Tapes", "Exit 14", "Glovebox"]
# (container, codec args, extension, sample rate, sample fmt)
FORMATS = [
    ("flac", ["-c:a", "flac", "-sample_fmt", "s32", "-ar", "96000"], ".flac"),   # FLAC 24/96
    ("flac", ["-c:a", "flac", "-sample_fmt", "s16", "-ar", "44100"], ".flac"),   # FLAC 16/44.1
    ("mp3", ["-c:a", "libmp3lame", "-b:a", "320k", "-ar", "44100"], ".mp3"),     # MP3 320
    ("m4a", ["-c:a", "aac", "-b:a", "256k", "-ar", "44100"], ".m4a"),            # AAC 256
    ("mp3", ["-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100"], ".mp3"),     # MP3 192
    ("wav", ["-c:a", "pcm_s16le", "-ar", "44100"], ".wav"),                      # WAV 16/44.1
]
NOTES = [220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0]


def cover_art(seed: int, size: int = 600) -> bytes:
    rnd = random.Random(seed)
    hue = rnd.random()

    def col(h, s, v):
        import colorsys
        r, g, b = colorsys.hsv_to_rgb(h % 1, s, v)
        return int(r * 255), int(g * 255), int(b * 255)

    img = Image.new("RGB", (size, size), col(hue, 0.5, 0.25))
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / size
        d.line([(0, y), (size, y)], fill=col(hue + 0.15 * t, 0.55, 0.25 + 0.6 * t))
    for _ in range(rnd.randint(3, 7)):
        r = rnd.randint(size // 10, size // 3)
        x, y = rnd.randint(0, size), rnd.randint(0, size)
        d.ellipse([x - r, y - r, x + r, y + r], fill=col(hue + rnd.uniform(0.3, 0.6), 0.6, rnd.uniform(0.6, 1)))
    img = img.filter(ImageFilter.GaussianBlur(size / 60))
    d = ImageDraw.Draw(img)
    for i in range(0, size, size // 24):
        d.line([(0, i), (size, i)], fill=col(hue, 0.3, 0.1), width=1)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def synth_expr(rnd: random.Random, loudness: float) -> str:
    root = rnd.choice(NOTES)
    ratios = rnd.choice([(1, 1.26, 1.5), (1, 1.19, 1.5), (1, 1.335, 1.68), (1, 1.5, 2.0)])
    tempo = rnd.uniform(0.8, 2.4)
    parts = [f"{0.22 * loudness:.3f}*sin(2*PI*{root * r:.2f}*t)" for r in ratios]
    parts.append(f"{0.12 * loudness:.3f}*sin(2*PI*{root / 2:.2f}*t)*(0.5+0.5*sin(2*PI*{tempo:.2f}*t))")
    return "(" + "+".join(parts) + f")*(0.75+0.25*sin(2*PI*{tempo / 4:.3f}*t))"


def make(out: Path, count: int, seconds: float | None, seed: int = 7) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    rnd = random.Random(seed)
    made = []
    for i in range(count):
        artist = ARTISTS[i % len(ARTISTS)]
        title = " ".join(rnd.sample(WORDS, 2))
        album = ALBUMS[i % len(ALBUMS)]
        fmt, args, ext = FORMATS[i % len(FORMATS)]
        dur = seconds if seconds else rnd.uniform(150, 290)
        loud = rnd.choice([0.35, 0.6, 1.0, 1.4, 0.8])  # deliberately uneven volume
        path = out / f"{i + 1:02d} - {artist} - {title}{ext}"
        expr = synth_expr(rnd, loud)
        subprocess.run(
            [tools.ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
             "-i", f"aevalsrc='{expr}|{expr}*0.97':s=44100:d={dur:.2f}",
             "-af", f"afade=t=in:d=1.5,afade=t=out:st={max(0.1, dur - 3):.2f}:d=3",
             *args, str(path)],
            check=True,
        )
        art = cover_art(seed * 100 + i % len(ALBUMS))
        year = 1994 + (i * 3) % 30
        if fmt == "flac":
            f = FLAC(path)
            f.update({"title": title, "artist": artist, "album": album, "tracknumber": str(i + 1), "date": str(year)})
            pic = Picture()
            pic.type, pic.mime, pic.data = 3, "image/jpeg", art
            f.add_picture(pic)
            f.save()
        elif fmt == "mp3":
            t = ID3()
            t.add(TIT2(encoding=3, text=title))
            t.add(TPE1(encoding=3, text=artist))
            t.add(TALB(encoding=3, text=album))
            t.add(TRCK(encoding=3, text=str(i + 1)))
            t.add(TDRC(encoding=3, text=str(year)))
            t.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover", data=art))
            t.save(path)
        elif fmt == "m4a":
            m = MP4(path)
            m["\xa9nam"], m["\xa9ART"], m["\xa9alb"], m["\xa9day"] = [title], [artist], [album], [str(year)]
            m["trkn"] = [(i + 1, count)]
            m["covr"] = [MP4Cover(art, imageformat=MP4Cover.FORMAT_JPEG)]
            m.save()
        # WAV keeps its "NN - Artist - Title" file name as the only tags
        made.append(path)
    return made


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", type=Path)
    ap.add_argument("--count", type=int, default=20)
    ap.add_argument("--seconds", type=float, default=None, help="length of every track (default: 2.5-5 min)")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    files = make(a.folder.expanduser(), a.count, a.seconds, a.seed)
    print(f"Wrote {len(files)} files to {a.folder}")


if __name__ == "__main__":
    main()
