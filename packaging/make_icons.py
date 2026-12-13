"""Draw the Spindle app icon (same mark as frontend/public/favicon.svg) as PNG, ICO and ICNS."""

from __future__ import annotations

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

INK = (18, 17, 16, 255)
BURN = (255, 122, 69, 255)
BURN2 = (255, 155, 107, 255)
SHINE = (255, 217, 196, 217)
PAPER = (236, 230, 218, 255)


def draw(size: int = 1024) -> Image.Image:
    ss = 4  # supersample, then scale down for smooth edges
    n = size * ss
    k = n / 64  # the SVG is drawn on a 64-unit grid
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def circle(r, **kw):
        d.ellipse([(32 - r) * k, (32 - r) * k, (32 + r) * k, (32 + r) * k], **kw)

    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=14 * k, fill=INK)
    circle(24, fill=BURN)
    # highlight arc: from the top (−90°) round to where the SVG path ends
    end = math.degrees(math.atan2(27.2 - 32, 50.4 - 32))
    r = 19
    d.arc([(32 - r) * k, (32 - r) * k, (32 + r) * k, (32 + r) * k], start=-90, end=end, fill=SHINE, width=round(2.6 * k))
    circle(9.5, fill=INK, outline=BURN2, width=round(1.4 * k))
    circle(3.2, fill=PAPER)
    return img.resize((size, size), Image.LANCZOS)


def write_all(out: Path) -> dict[str, Path]:
    out.mkdir(parents=True, exist_ok=True)
    big = draw(1024)
    paths = {"png": out / "spindle.png", "ico": out / "spindle.ico", "icns": out / "spindle.icns"}
    big.save(paths["png"])
    big.save(paths["ico"], sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    big.save(paths["icns"])
    return paths


if __name__ == "__main__":
    for kind, p in write_all(Path(sys.argv[1] if len(sys.argv) > 1 else "packaging/build/icons")).items():
        print(kind, p, p.stat().st_size)
