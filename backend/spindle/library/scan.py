"""Add audio files to the library: hash, read tags, save embedded art, flag duplicates."""

from __future__ import annotations

import hashlib
import io
import os
import re
from collections.abc import Callable
from pathlib import Path

from PIL import Image
from sqlmodel import Session, select

from .. import config
from ..models import SourceFile
from . import tags

ART_MAX_PX = 1400


def file_hash(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _save_art(data: bytes, digest: str) -> str | None:
    """Store embedded art as a JPEG/PNG in the cache, at most ART_MAX_PX square."""
    out = config.cache_dir() / "art"
    out.mkdir(exist_ok=True)
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        return None
    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    if max(img.size) > ART_MAX_PX:
        img.thumbnail((ART_MAX_PX, ART_MAX_PX))
    if has_alpha:
        p = out / f"{digest}.png"
        img.save(p, "PNG")
    else:
        p = out / f"{digest}.jpg"
        img.convert("RGB").save(p, "JPEG", quality=92)
    return str(p)


def _norm(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def find_duplicate(session: Session, sf: SourceFile) -> str | None:
    same_hash = session.exec(
        select(SourceFile).where(SourceFile.hash == sf.hash, SourceFile.id != sf.id)
    ).first()
    if same_hash:
        return same_hash.id
    if not sf.title:
        return None
    candidates = session.exec(
        select(SourceFile).where(SourceFile.id != sf.id, SourceFile.missing == False)  # noqa: E712
    ).all()
    for c in candidates:
        if (
            _norm(c.title) == _norm(sf.title)
            and _norm(c.artist) == _norm(sf.artist)
            and abs(c.duration_ms - sf.duration_ms) <= 2000
        ):
            return c.id
    return None


def index_file(session: Session, path: Path, uploaded: bool = False) -> SourceFile:
    path = path.resolve()
    st = path.stat()
    existing = session.exec(select(SourceFile).where(SourceFile.path == str(path))).first()
    if existing and existing.mtime == st.st_mtime and existing.size_bytes == st.st_size and not existing.missing:
        return existing

    info = tags.read(path)
    digest = file_hash(path)
    sf = existing or SourceFile(path=str(path), hash=digest, format=info.format)
    sf.hash = digest
    sf.size_bytes = st.st_size
    sf.mtime = st.st_mtime
    sf.format = info.format
    sf.codec = info.codec
    sf.lossless = info.lossless
    sf.sample_rate = info.sample_rate
    sf.bit_depth = info.bit_depth
    sf.bitrate_kbps = info.bitrate_kbps
    sf.channels = info.channels
    sf.duration_ms = info.duration_ms
    sf.missing = False
    sf.uploaded = sf.uploaded or uploaded
    if not sf.tags_edited:  # keep the user's corrections
        sf.title = info.title
        sf.artist = info.artist
        sf.album = info.album
        sf.album_artist = info.album_artist
        sf.track_no = info.track_no
        sf.year = info.year
        sf.genre = info.genre
    sf.art_path = _save_art(info.art[0], digest) if info.art else None
    session.add(sf)
    session.flush()
    sf.duplicate_of = find_duplicate(session, sf)
    session.add(sf)
    session.commit()
    session.refresh(sf)
    return sf


def iter_audio(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for name in sorted(filenames):
            p = Path(dirpath) / name
            if tags.is_audio(p):
                yield p


def scan_folder(
    session: Session,
    root: Path,
    on_progress: Callable[[int, int, str], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> dict:
    root = root.expanduser().resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Folder not found: {root}")
    files = list(iter_audio(root))
    added, updated, failed = 0, 0, []
    seen = set()
    for i, p in enumerate(files):
        if should_stop and should_stop():
            break
        if on_progress:
            on_progress(i, len(files), p.name)
        before = session.exec(select(SourceFile).where(SourceFile.path == str(p.resolve()))).first()
        before_mtime = before.mtime if before else None
        try:
            sf = index_file(session, p)
        except Exception as exc:  # unreadable or corrupt file
            session.rollback()
            failed.append({"path": str(p), "error": str(exc)})
            continue
        seen.add(sf.path)
        if before is None:
            added += 1
        elif before_mtime != sf.mtime:
            updated += 1
    # Files that used to be in this folder but are gone now
    prefix = str(root) + os.sep
    missing = 0
    for sf in session.exec(select(SourceFile).where(SourceFile.path.startswith(prefix))).all():
        if sf.path not in seen and not Path(sf.path).exists() and not sf.missing:
            sf.missing = True
            session.add(sf)
            missing += 1
    session.commit()
    if on_progress:
        on_progress(len(files), len(files), "")
    return {"found": len(files), "added": added, "updated": updated, "missing": missing, "failed": failed}


_UNSAFE = re.compile(r"[^A-Za-z0-9 ._()\[\]&,'!+-]")


def safe_relative(name: str) -> Path:
    """Sanitize a browser-provided relative path (folder drops keep their structure)."""
    parts = [p for p in re.split(r"[\\/]+", name) if p not in ("", ".", "..")]
    cleaned = [(_UNSAFE.sub("_", p).strip(" .") or "_")[:120] for p in parts][-4:]
    return Path(*cleaned) if cleaned else Path("upload")


def unique_upload_path(rel: Path) -> Path:
    dest = config.library_dir() / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        return dest
    stem, suf = dest.stem, dest.suffix
    n = 2
    while (dest.parent / f"{stem} ({n}){suf}").exists():
        n += 1
    return dest.parent / f"{stem} ({n}){suf}"
