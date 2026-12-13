"""Glue between the database and the audio/burn modules."""

from __future__ import annotations

import asyncio
from pathlib import Path

from sqlmodel import Session, select

from . import config, db
from .audio import capacity, leveling, prepare
from .models import Disc, LoudnessMeasure, SourceFile
from .serialize import disc_json, source_json


def disc_dict(d: Disc) -> dict:
    return disc_json(d)


def sources_for(session: Session, disc: Disc) -> dict[str, SourceFile]:
    ids = {t["sourceId"] for t in disc.tracks or []}
    if not ids:
        return {}
    rows = session.exec(select(SourceFile).where(SourceFile.id.in_(ids))).all()
    return {r.id: r for r in rows}


def capacity_for(session: Session, disc: Disc) -> dict:
    srcs = sources_for(session, disc)
    return capacity.compute(disc_dict(disc), {k: source_json(v) for k, v in srcs.items()}).to_json()


def measure_store():
    def get(key: str) -> dict | None:
        with db.session() as s:
            m = s.get(LoudnessMeasure, key)
            if not m:
                return None
            return {"input_i": m.input_i, "input_tp": m.input_tp, "input_lra": m.input_lra,
                    "input_thresh": m.input_thresh}

    def put(key: str, m: dict) -> None:
        with db.session() as s:
            s.merge(LoudnessMeasure(key=key, **m))
            s.commit()

    return get, put


def thumb_path(disc_id: str) -> Path:
    return config.thumbs_dir() / f"{disc_id}.png"


async def analyze(disc_id: str, job) -> dict:
    with db.session() as s:
        disc = s.get(Disc, disc_id)
        if not disc:
            raise ValueError("Disc not found")
        d = disc_dict(disc)
        srcs = sources_for(s, disc)
    if not d["tracks"]:
        return {"tracks": []}
    missing = [t for t in d["tracks"] if t["sourceId"] not in srcs]
    if missing:
        raise ValueError("Some tracks' files are missing from the library")
    get, put = measure_store()
    measures = await prepare.measure_all(get, put, d, srcs, job.update, job.cancel_event)
    durations = [capacity.effective_ms(t, srcs[t["sourceId"]].duration_ms) for t in d["tracks"]]
    mode = d["leveling"] if d["leveling"] != "off" else "track"
    gains = leveling.compute(mode, float(d["targetLoudness"]), measures, durations)
    disc_l = leveling.disc_loudness(measures, durations)
    with db.session() as s:
        disc = s.get(Disc, disc_id)
        tracks = list(disc.tracks)
        by_id = {t["id"]: i for i, t in enumerate(tracks)}
        for t, g in zip(d["tracks"], gains, strict=True):
            if t["id"] in by_id:
                tracks[by_id[t["id"]]] = {**tracks[by_id[t["id"]]],
                                          "gainDb": g.gain_db if d["leveling"] != "off" else None}
        disc.tracks = tracks
        s.add(disc)
        s.commit()
    return {
        "discLoudness": round(disc_l, 2),
        "tracks": [
            {"id": t["id"], "loudness": round(m["input_i"], 2), "truePeak": round(m["input_tp"], 2),
             "lra": round(m["input_lra"], 2), "gainDb": g.gain_db, "limited": g.limit}
            for t, m, g in zip(d["tracks"], measures, gains, strict=True)
        ],
    }


async def run_prepare(disc_id: str, job) -> prepare.Prepared:
    with db.session() as s:
        disc = s.get(Disc, disc_id)
        if not disc:
            raise ValueError("Disc not found")
        d = disc_dict(disc)
        srcs = sources_for(s, disc)
    missing = [t for t in d["tracks"] if t["sourceId"] not in srcs]
    if missing:
        raise prepare.PrepareError(f"{len(missing)} track(s) refer to files no longer in the library")
    p = await prepare.prepare(d, srcs, measure_store(), job.update, job.cancel_event, thumb_path(disc_id))
    if d["leveling"] != "off":
        with db.session() as s:
            disc = s.get(Disc, disc_id)
            disc.tracks = [{**t, "gainDb": g} for t, g in zip(disc.tracks, p.gains, strict=False)]
            s.add(disc)
            s.commit()
    return p


_burn_lock = asyncio.Lock()


def burn_lock() -> asyncio.Lock:
    return _burn_lock
