"""`.spindle` project files: a zip of the disc settings and art, audio optional (spec 5.5)."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path
from typing import Any

from sqlmodel import Session, select

from . import config
from .library.scan import index_file, safe_relative, unique_upload_path
from .models import Disc, SourceFile, new_id, now_iso
from .serialize import disc_json, normalize_tracks, source_json

FORMAT = "spindle-project"
VERSION = 1


def asset_ids(obj: Any) -> set[str]:
    found: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == "assetId" and isinstance(v, str):
                found.add(v)
            else:
                found |= asset_ids(v)
    elif isinstance(obj, list):
        for v in obj:
            found |= asset_ids(v)
    return found


def export(session: Session, disc: Disc, dest: Path, include_audio: bool) -> Path:
    ids = {t["sourceId"] for t in disc.tracks or []}
    sources = session.exec(select(SourceFile).where(SourceFile.id.in_(ids))).all() if ids else []
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        manifest = {
            "format": FORMAT,
            "version": VERSION,
            "exportedAt": now_iso(),
            "disc": disc_json(disc),
            "sources": [source_json(s) for s in sources],
            "includesAudio": include_audio,
        }
        z.writestr("disc.json", json.dumps(manifest, indent=2))
        for a in asset_ids(disc.art):
            p = config.art_dir() / Path(a).name
            if p.exists():
                z.write(p, f"art/{p.name}")
        thumb = config.thumbs_dir() / f"{disc.id}.png"
        if thumb.exists():
            z.write(thumb, "thumbnail.png")
        if include_audio:
            for s in sources:
                p = Path(s.path)
                if p.exists():
                    z.write(p, f"audio/{s.id}{p.suffix.lower()}", compress_type=zipfile.ZIP_STORED)
    return dest


def import_(session: Session, archive: Path) -> dict:
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read("disc.json"))
        if manifest.get("format") != FORMAT:
            raise ValueError("Not a Spindle project file")
        d = manifest["disc"]
        names = set(z.namelist())
        for n in names:
            if n.startswith("art/") and not n.endswith("/"):
                target = config.art_dir() / Path(n).name
                if not target.exists():
                    target.write_bytes(z.read(n))
        id_map: dict[str, str] = {}
        dropped = 0
        for src in manifest.get("sources", []):
            match = session.exec(select(SourceFile).where(SourceFile.hash == src["hash"])).first()
            if match is None:
                audio_name = next((n for n in names if n.startswith(f"audio/{src['id']}.")), None)
                if audio_name:
                    rel = safe_relative(f"imported/{Path(src['path']).name}")
                    dest = unique_upload_path(rel)
                    dest.write_bytes(z.read(audio_name))
                    match = index_file(session, dest, uploaded=True)
                elif Path(src["path"]).exists():
                    match = index_file(session, Path(src["path"]))
            if match is not None:
                id_map[src["id"]] = match.id
        tracks = []
        for t in d.get("tracks", []):
            if t["sourceId"] in id_map:
                tracks.append({**t, "sourceId": id_map[t["sourceId"]], "id": new_id()})
            else:
                dropped += 1
        disc = Disc(
            title=d.get("title") or "Imported Disc", subtitle=d.get("subtitle"),
            performer=d.get("performer") or "Various Artists", mode=d.get("mode", "audio"),
            disc_capacity=d.get("discCapacity", 80), mp3_bitrate=d.get("mp3Bitrate", 320),
            leveling=d.get("leveling", "off"), target_loudness=d.get("targetLoudness", -14),
            continuous_mix=bool(d.get("continuousMix")), notes=d.get("notes"),
            tracks=normalize_tracks(tracks), art=d.get("art"),
        )
        session.add(disc)
        session.commit()
        if "thumbnail.png" in names:
            (config.thumbs_dir() / f"{disc.id}.png").write_bytes(z.read("thumbnail.png"))
            disc.has_thumb = True
            session.add(disc)
            session.commit()
    return {"discId": disc.id, "droppedTracks": dropped}
