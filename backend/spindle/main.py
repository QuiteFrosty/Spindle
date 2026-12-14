"""Spindle local backend. All routes live under /api; the built
frontend is served from / when it exists, so one process runs the whole app."""

from __future__ import annotations

import asyncio
import contextlib
import io
import mimetypes
import os
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from PIL import Image
from sqlmodel import Session, col, select
from starlette.background import BackgroundTask

from . import __version__, config, db, jobs, services, spindlefile, tools
from .audio import preview
from .audio.prepare import PrepareError, load_prepared, signature
from .burn.base import BurnOptions
from .burn.select import get_burner
from .library.scan import index_file, safe_relative, scan_folder, unique_upload_path
from .library.tags import is_audio
from .models import BurnRecord, Disc, Setting, SourceFile, new_id, now_iso
from .security import LocalOnlyMiddleware
from .serialize import DISC_FIELDS, burn_json, disc_json, normalize_tracks, source_json

api = APIRouter(prefix="/api")
SessionDep = Depends(db.get_session)


def _disc_or_404(s: Session, disc_id: str) -> Disc:
    d = s.get(Disc, disc_id)
    if not d:
        raise HTTPException(404, "Disc not found")
    return d


def _source_or_404(s: Session, source_id: str) -> SourceFile:
    sf = s.get(SourceFile, source_id)
    if not sf:
        raise HTTPException(404, "File not found in library")
    return sf


def _burns(s: Session, disc_id: str) -> list[BurnRecord]:
    return list(s.exec(select(BurnRecord).where(BurnRecord.disc_id == disc_id).order_by(col(BurnRecord.at).desc())).all())


# ---------------------------------------------------------------- system

@api.get("/health")
def health():
    burner = get_burner()
    return {"ok": True, "version": __version__, "burner": burner.name, "tools": tools.summary()}


@api.get("/settings")
def get_settings(s: Session = SessionDep):
    return {row.key: row.value for row in s.exec(select(Setting)).all()}


@api.put("/settings")
def put_settings(body: dict[str, Any] = Body(...), s: Session = SessionDep):
    for k, v in body.items():
        if k not in {"watchFolder", "printPaper", "defaultSpeed"}:
            raise HTTPException(400, f"Unknown setting {k}")
        if v in (None, ""):
            row = s.get(Setting, k)
            if row:
                s.delete(row)
        else:
            if k == "watchFolder" and not Path(str(v)).expanduser().is_dir():
                raise HTTPException(400, "That folder does not exist")
            s.merge(Setting(key=k, value=str(v)))
    s.commit()
    return get_settings(s)


# ---------------------------------------------------------------- library

@api.post("/library/scan")
async def library_scan(body: dict[str, Any] = Body(...)):
    path = Path(str(body.get("path") or "")).expanduser()
    if not path.is_dir():
        raise HTTPException(400, f"Folder not found: {path}")
    job = jobs.Job("scan", title=f"Scanning {path}")

    async def work(j: jobs.Job):
        def prog(i, n, name):
            j.update(stage="scan", message=f"Reading {name}" if name else "Done", progress=i / n if n else 1,
                     current=i, total=n)

        def blocking():
            with db.session() as s:
                return scan_folder(s, path, prog, j.cancel_event.is_set)

        return await asyncio.to_thread(blocking)

    jobs.start(job, work)
    return job.snapshot()


@api.post("/library/upload")
async def library_upload(files: list[UploadFile] = File(...), paths: list[str] = Form(default=[]),
                         s: Session = SessionDep):
    added, failed = [], []
    for i, up in enumerate(files):
        rel = safe_relative(paths[i] if i < len(paths) and paths[i] else (up.filename or "upload"))
        if not is_audio(rel):
            failed.append({"name": str(rel), "error": "Not a supported audio file"})
            continue
        dest = unique_upload_path(rel)
        with dest.open("wb") as fh:
            await asyncio.to_thread(shutil.copyfileobj, up.file, fh, 1 << 20)
        try:
            sf = await asyncio.to_thread(index_file, s, dest, True)
            added.append(source_json(sf))
        except Exception as exc:
            s.rollback()
            dest.unlink(missing_ok=True)
            reason = str(exc) if isinstance(exc, ValueError) else "Spindle couldn't read this file."
            failed.append({"name": str(rel), "error": reason})
    return {"added": added, "failed": failed}


@api.get("/library")
def library_list(q: str = "", format: str = "", s: Session = SessionDep):
    stmt = select(SourceFile)
    if format:
        stmt = stmt.where(SourceFile.format == format)
    rows = s.exec(stmt).all()
    if q:
        terms = q.lower().split()
        rows = [r for r in rows if all(t in f"{r.title} {r.artist} {r.album or ''} {Path(r.path).name}".lower() for t in terms)]
    rows = sorted(rows, key=lambda r: ((r.artist or "").lower(), (r.album or "").lower(), r.track_no or 0, r.title.lower()))
    return [source_json(r) for r in rows]


@api.get("/library/{source_id}")
def library_get(source_id: str, s: Session = SessionDep):
    return source_json(_source_or_404(s, source_id))


@api.patch("/library/{source_id}")
def library_patch(source_id: str, body: dict[str, Any] = Body(...), s: Session = SessionDep):
    """Fix tags inside Spindle; the original file is never changed."""
    sf = _source_or_404(s, source_id)
    for k, attr in {"title": "title", "artist": "artist", "album": "album", "year": "year", "genre": "genre"}.items():
        if k in body:
            v = body[k]
            if k == "year":
                v = int(v) if v not in (None, "") else None
            elif v is not None:
                v = str(v).strip()[:200]
            setattr(sf, attr, v)
            sf.tags_edited = True
    s.add(sf)
    s.commit()
    return source_json(sf)


@api.delete("/library/{source_id}")
def library_delete(source_id: str, s: Session = SessionDep):
    sf = _source_or_404(s, source_id)
    used = [d.title for d in s.exec(select(Disc)).all() if any(t["sourceId"] == source_id for t in d.tracks or [])]
    if used:
        raise HTTPException(409, f"Used on: {', '.join(used[:5])}")
    if sf.uploaded and str(config.library_dir()) in sf.path:
        Path(sf.path).unlink(missing_ok=True)
    s.delete(sf)
    s.commit()
    return {"ok": True}


@api.get("/library/{source_id}/art")
def library_art(source_id: str, s: Session = SessionDep):
    sf = _source_or_404(s, source_id)
    if not sf.art_path or not Path(sf.art_path).exists():
        raise HTTPException(404, "No embedded art")
    return FileResponse(sf.art_path, headers={"Cache-Control": "max-age=86400"})


@api.get("/library/{source_id}/audio")
async def library_audio(source_id: str, s: Session = SessionDep):
    sf = _source_or_404(s, source_id)
    if not Path(sf.path).exists():
        raise HTTPException(404, "File is missing")
    p = await asyncio.to_thread(preview.preview_path, sf)
    media = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    if p.suffix.lower() == ".flac":
        media = "audio/flac"
    return FileResponse(p, media_type=media)


@api.get("/library/{source_id}/peaks")
async def library_peaks(source_id: str, n: int = 1600, s: Session = SessionDep):
    sf = _source_or_404(s, source_id)
    return await asyncio.to_thread(preview.peaks, sf, n)


# ---------------------------------------------------------------- discs

@api.get("/discs")
def discs_list(s: Session = SessionDep):
    return [disc_json(d) for d in s.exec(select(Disc).order_by(col(Disc.updated_at).desc())).all()]


@api.post("/discs")
def disc_create(body: dict[str, Any] = Body(default={}), s: Session = SessionDep):
    d = Disc()
    _apply_patch(d, body)
    s.add(d)
    s.commit()
    return disc_json(d)


def _apply_patch(d: Disc, body: dict[str, Any]) -> None:
    for k, v in body.items():
        if k in DISC_FIELDS:
            attr, conv = DISC_FIELDS[k]
            try:
                setattr(d, attr, conv(v))
            except (TypeError, ValueError) as exc:
                raise HTTPException(400, f"{k}: {exc}") from exc
    if "tracks" in body:
        try:
            d.tracks = normalize_tracks(list(body["tracks"]))
        except (KeyError, TypeError) as exc:
            raise HTTPException(400, "Each track needs a sourceId") from exc
    d.updated_at = now_iso()


@api.get("/discs/{disc_id}")
def disc_get(disc_id: str, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    return disc_json(d, _burns(s, disc_id))


@api.patch("/discs/{disc_id}")
def disc_patch(disc_id: str, body: dict[str, Any] = Body(...), s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    if "tracks" in body:
        ids = {t.get("sourceId") for t in body["tracks"]}
        found = set(s.exec(select(SourceFile.id).where(col(SourceFile.id).in_(ids))).all()) if ids else set()
        if ids - found:
            raise HTTPException(400, "Unknown sourceId in tracks")
    _apply_patch(d, body)
    s.add(d)
    s.commit()
    return disc_json(d, _burns(s, disc_id))


@api.delete("/discs/{disc_id}")
def disc_delete(disc_id: str, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    for b in _burns(s, disc_id):
        s.delete(b)
    s.delete(d)
    s.commit()
    shutil.rmtree(config.out_dir() / disc_id, ignore_errors=True)
    services.thumb_path(disc_id).unlink(missing_ok=True)
    return {"ok": True}


@api.post("/discs/{disc_id}/duplicate")
def disc_duplicate(disc_id: str, s: Session = SessionDep):
    src = _disc_or_404(s, disc_id)
    d = Disc(**{k: getattr(src, k) for k in (
        "subtitle", "performer", "mode", "disc_capacity", "mp3_bitrate", "leveling",
        "target_loudness", "continuous_mix", "art")})
    d.title = f"{src.title} (copy)"[:120]
    d.tracks = [{**t, "id": new_id()} for t in src.tracks or []]
    s.add(d)
    s.commit()
    if services.thumb_path(disc_id).exists():
        shutil.copyfile(services.thumb_path(disc_id), services.thumb_path(d.id))
        d.has_thumb = True
        s.add(d)
        s.commit()
    return disc_json(d)


@api.get("/discs/{disc_id}/capacity")
def disc_capacity(disc_id: str, s: Session = SessionDep):
    return services.capacity_for(s, _disc_or_404(s, disc_id))


@api.post("/discs/{disc_id}/analyze")
async def disc_analyze(disc_id: str, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    job = jobs.Job("analyze", disc_id, f"Measuring loudness for {d.title}")
    jobs.start(job, lambda j: services.analyze(disc_id, j))
    return job.snapshot()


@api.post("/discs/{disc_id}/prepare")
async def disc_prepare(disc_id: str, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    job = jobs.Job("prepare", disc_id, f"Preparing {d.title}")

    async def work(j: jobs.Job):
        try:
            p = await services.run_prepare(disc_id, j)
        except PrepareError as exc:
            raise RuntimeError(str(exc)) from exc
        with db.session() as s2:
            s2.add(BurnRecord(disc_id=disc_id, kind="export", result="success",
                              drive="(export)", log=f"Prepared {len(p.files)} files in {p.dir}"))
            s2.commit()
        return {"dir": str(p.dir), "files": [f.name for f in p.files], "mode": p.mode,
                "download": f"/api/discs/{disc_id}/export.zip?mode={p.mode}"}

    jobs.start(job, work)
    return job.snapshot()


@api.get("/discs/{disc_id}/export.zip")
def disc_export_zip(disc_id: str, mode: str | None = None, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    mode = mode or d.mode
    p = load_prepared(disc_id, mode)
    if not p:
        raise HTTPException(409, "Prepare the disc first")
    tmp = tempfile.NamedTemporaryFile(suffix=".zip", delete=False)
    tmp.close()
    folder = _safe_name(d.title)
    with zipfile.ZipFile(tmp.name, "w") as z:
        for f in sorted(p.dir.iterdir()):
            if f.is_file() and f.name != "spindle-prepared.json":
                comp = zipfile.ZIP_STORED if f.suffix in (".wav", ".mp3") else zipfile.ZIP_DEFLATED
                z.write(f, f"{folder}/{f.name}", compress_type=comp)
    return FileResponse(tmp.name, media_type="application/zip", filename=f"{folder}.zip",
                        background=BackgroundTask(Path(tmp.name).unlink, missing_ok=True))


def _safe_name(title: str) -> str:
    """A file and folder name that works on every system: "AC/DC: Björk?" -> "ACDC Bjork"."""
    import re

    from .audio.prepare import ascii_fold

    name = re.sub(r"[^A-Za-z0-9 _.,'()&!+-]+", "", ascii_fold(title))
    return re.sub(r"\s{2,}", " ", name).strip(" .")[:100] or "Spindle Disc"


@api.get("/discs/{disc_id}/prepared")
def disc_prepared(disc_id: str, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    srcs = services.sources_for(s, d)
    dd = disc_json(d)
    sig = signature(dd, srcs) if all(t["sourceId"] in srcs for t in dd["tracks"]) and dd["tracks"] else None
    p = load_prepared(disc_id, d.mode, sig) if sig else None
    return {"upToDate": p is not None, "prepared": p.to_json() if p else None}


@api.post("/discs/{disc_id}/thumbnail")
async def disc_thumbnail(disc_id: str, request: Request, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    data = await request.body()
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception as exc:
        raise HTTPException(400, "Expected a PNG image") from exc
    img.thumbnail((800, 800))
    img.save(services.thumb_path(disc_id), "PNG")
    d.has_thumb = True
    d.updated_at = now_iso()
    s.add(d)
    s.commit()
    return {"thumbUrl": disc_json(d)["thumbUrl"]}


@api.get("/discs/{disc_id}/thumbnail")
def disc_thumbnail_get(disc_id: str):
    p = services.thumb_path(disc_id)
    if not p.exists():
        raise HTTPException(404, "No thumbnail yet")
    return FileResponse(p, media_type="image/png")


@api.get("/discs/{disc_id}/export.spindle")
def disc_export_project(disc_id: str, audio: bool = False, s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    tmp = tempfile.NamedTemporaryFile(suffix=".spindle", delete=False)
    tmp.close()
    spindlefile.export(s, d, Path(tmp.name), audio)
    return FileResponse(tmp.name, media_type="application/zip", filename=f"{_safe_name(d.title)}.spindle",
                        background=BackgroundTask(Path(tmp.name).unlink, missing_ok=True))


@api.post("/discs/import")
async def disc_import(file: UploadFile = File(...), s: Session = SessionDep):
    with tempfile.NamedTemporaryFile(suffix=".spindle", delete=False) as tmp:
        shutil.copyfileobj(file.file, tmp)
    try:
        return await asyncio.to_thread(spindlefile.import_, s, Path(tmp.name))
    except (ValueError, KeyError, zipfile.BadZipFile) as exc:
        raise HTTPException(400, f"Could not import: {exc}") from exc
    finally:
        Path(tmp.name).unlink(missing_ok=True)


# ---------------------------------------------------------------- burning

@api.get("/drives")
async def drives():
    burner = get_burner()
    out = []
    for drv in await burner.list_drives():
        try:
            status = await asyncio.wait_for(burner.media_status(drv.id), 20)
        except Exception as exc:  # a busy or odd drive should not break the list
            from .burn.base import MediaStatus
            status = MediaStatus(present=None, message=str(exc) or "Could not read the drive")
        out.append({**drv.to_json(), "media": status.to_json()})
    return {
        "burner": burner.name,
        "cdText": burner.supports_cdtext,
        "simulate": burner.supports_simulate,
        "drives": out,
        "busy": bool(jobs.active("burn")),
    }


@api.post("/discs/{disc_id}/burn")
async def disc_burn(disc_id: str, body: dict[str, Any] = Body(...), s: Session = SessionDep):
    d = _disc_or_404(s, disc_id)
    burner = get_burner()
    if burner.name == "export-only":
        raise HTTPException(409, "No burner found. Use Export to get a burn-ready folder.")
    if jobs.active("burn"):
        raise HTTPException(409, "Another burn is running")
    cap = services.capacity_for(s, d)
    if not cap["fits"]:
        raise HTTPException(409, "; ".join(cap["problems"]) or "The playlist does not fit")
    opts = BurnOptions(
        drive=str(body.get("drive") or ""),
        speed=max(1, min(52, int(body.get("speed") or 16))),
        verify=bool(body.get("verify", False)),
        eject=bool(body.get("eject", True)),
        simulate=bool(body.get("simulate", False)),
    )
    if not opts.drive:
        raise HTTPException(400, "Choose a drive")
    mode = d.mode
    job = jobs.Job("burn", disc_id, f"Burning {d.title}")

    async def work(j: jobs.Job):
        async with services.burn_lock():
            j.update(stage="check", message="Checking the disc in the drive")
            st = await burner.media_status(opts.drive)
            if st.present is False:
                raise RuntimeError("Insert a blank CD-R and try again.")
            if st.blank is False and not opts.simulate:
                raise RuntimeError("The disc in the drive is not blank.")
            if st.kind == "CD-RW":
                j.update(message="Warning: this is a CD-RW, which many car stereos cannot read.")
            if st.kind == "DVD":
                raise RuntimeError("That's a DVD. Insert a CD-R.")
            j.update(stage="prepare", message="Preparing audio (everything is converted before burning)", progress=0)
            p = await services.run_prepare(disc_id, j)
            if st.capacity_frames and p.total_frames and p.total_frames > st.capacity_frames:
                raise RuntimeError("The disc in the drive is too small for this playlist.")
            j.cancellable = True
            j.update(stage="leadin", message="Starting the burn", progress=0)
            burn = burner.burn_audio if mode == "audio" else burner.burn_data
            result = None
            try:
                result = await burn(p, opts, j.update, j.cancel_event)
            finally:
                outcome = ("cancelled" if j.cancel_event.is_set() else
                           "success" if result and result.ok else "failed")
                with db.session() as s2:
                    s2.add(BurnRecord(
                        disc_id=disc_id, kind="simulate" if opts.simulate or burner.name == "simulated" else mode,
                        drive=opts.drive, speed=f"{opts.speed}x", verified=bool(result and result.verified),
                        result=outcome, log=(result.log[-20000:] if result else None),
                    ))
                    s2.commit()
            if not result.ok:
                raise RuntimeError(result.message)
            j.update(stage="done", message="Done. The disc is ready." if opts.eject else "Done.")
            return {"verified": result.verified, "message": result.message}

    jobs.start(job, work)
    return job.snapshot()


# ---------------------------------------------------------------- jobs

@api.get("/jobs")
def jobs_list():
    return [j.snapshot() for j in jobs.active()]


@api.get("/jobs/{job_id}")
def job_get(job_id: str):
    j = jobs.get(job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return j.snapshot()


@api.get("/jobs/{job_id}/events")
async def job_events(job_id: str):
    j = jobs.get(job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return StreamingResponse(jobs.sse(j), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@api.post("/jobs/{job_id}/cancel")
def job_cancel(job_id: str):
    j = jobs.get(job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    j.cancel_event.set()
    return j.snapshot()


# ---------------------------------------------------------------- art assets

ALLOWED_IMG = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}


@api.post("/assets")
async def asset_upload(file: UploadFile = File(...)):
    data = await file.read()
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        fmt = Image.MIME.get(img.format or "", "")
    except Exception as exc:
        raise HTTPException(400, "Not an image") from exc
    ext = ALLOWED_IMG.get(fmt)
    name = f"{new_id()}{ext or '.png'}"
    dest = config.art_dir() / name
    if ext:
        dest.write_bytes(data)
    else:  # convert e.g. TIFF/BMP to PNG
        img.save(dest, "PNG")
    return {"assetId": name, "url": f"/api/assets/{name}", "width": img.width, "height": img.height}


@api.get("/assets/{name}")
def asset_get(name: str):
    p = config.art_dir() / Path(name).name
    if not p.exists():
        raise HTTPException(404, "Image not found")
    return FileResponse(p, headers={"Cache-Control": "max-age=31536000, immutable"})


# ---------------------------------------------------------------- shelf

@api.get("/shelf")
def shelf(s: Session = SessionDep):
    out = []
    for d in s.exec(select(Disc).order_by(col(Disc.created_at).desc())).all():
        cap = services.capacity_for(s, d)
        burns = _burns(s, d.id)
        real = [b for b in burns if b.kind in ("audio", "mp3") and b.result == "success"]
        out.append({
            **{k: v for k, v in disc_json(d).items() if k not in ("tracks", "art")},
            "trackCount": len(d.tracks or []),
            "durationMs": cap["usedMs"],
            "burnCount": len(real),
            "lastBurn": burn_json(burns[0]) if burns else None,
        })
    return out


# ---------------------------------------------------------------- app

async def _watch_loop():
    """Rescan the watched folder now and then."""
    while True:
        await asyncio.sleep(20)
        try:
            with db.session() as s:
                row = s.get(Setting, "watchFolder")
                if not row or not Path(row.value).expanduser().is_dir():
                    continue
                if jobs.active("scan"):
                    continue
                await asyncio.to_thread(scan_folder, s, Path(row.value))
        except Exception:  # pragma: no cover - never crash the server
            continue


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    db.engine()
    task = asyncio.create_task(_watch_loop())
    try:
        yield
    finally:
        task.cancel()


def create_app() -> FastAPI:
    app = FastAPI(title="Spindle", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added last so it runs first: refuse other websites before CORS or any route sees the request.
    app.add_middleware(LocalOnlyMiddleware)
    app.include_router(api)

    @app.exception_handler(PrepareError)
    async def _prep_err(_req, exc: PrepareError):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    dist = config.frontend_dist()

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        if not (dist / "index.html").exists():
            return Response(
                "<h1>Spindle backend is running</h1><p>Build the frontend (cd frontend && npm run build) "
                "or start the dev server (npm run dev) and open http://localhost:5173.</p>",
                media_type="text/html",
            )
        root = os.path.realpath(dist)
        target = os.path.realpath(os.path.join(root, path))
        # only files inside the built frontend; everything else is a client-side route
        if path and target.startswith(root + os.sep) and os.path.isfile(target):
            return FileResponse(target)
        return FileResponse(dist / "index.html")

    return app


app = create_app()
