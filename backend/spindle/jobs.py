"""Background jobs with live progress over Server-Sent Events."""

from __future__ import annotations

import asyncio
import json
import time
import traceback
from collections.abc import Awaitable, Callable
from typing import Any

from .models import new_id
from .proc import Cancelled

TERMINAL = {"success", "failed", "cancelled"}


class Job:
    def __init__(self, kind: str, disc_id: str | None = None, title: str = ""):
        self.id = new_id()
        self.kind = kind
        self.disc_id = disc_id
        self.title = title
        self.status = "queued"
        self.stage = "queued"
        self.message = ""
        self.progress: float | None = None
        self.detail: dict[str, Any] = {}
        self.log: list[str] = []
        self.result: dict[str, Any] | None = None
        self.error: str | None = None
        self.created = time.time()
        self.finished: float | None = None
        self.cancel_event = asyncio.Event()
        self.cancellable = True
        self._subs: list[asyncio.Queue] = []
        self.task: asyncio.Task | None = None

    def snapshot(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "discId": self.disc_id,
            "title": self.title,
            "status": self.status,
            "stage": self.stage,
            "message": self.message,
            "progress": self.progress,
            "detail": self.detail,
            "result": self.result,
            "error": self.error,
            "cancellable": self.cancellable and self.status not in TERMINAL,
            "logTail": self.log[-12:],
        }

    def _publish(self) -> None:
        snap = self.snapshot()
        for q in list(self._subs):
            q.put_nowait(snap)

    def update(self, stage: str | None = None, message: str | None = None,
               progress: float | None = None, **detail: Any) -> None:
        if stage:
            self.stage = stage
        if message is not None:
            self.message = message
            self.log.append(message)
        if progress is not None:
            self.progress = max(0.0, min(1.0, progress))
        if detail:
            self.detail.update(detail)
        self._publish()

    def add_log(self, line: str) -> None:
        self.log.append(line)
        if len(self.log) > 5000:
            del self.log[:1000]

    def finish(self, status: str, result: dict | None = None, error: str | None = None) -> None:
        self.status = status
        self.result = result
        self.error = error
        self.finished = time.time()
        self.stage = status
        if status == "success":
            self.progress = 1.0
        self._publish()
        for q in list(self._subs):
            q.put_nowait(None)

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        self._subs.append(q)
        q.put_nowait(self.snapshot())
        if self.status in TERMINAL:
            q.put_nowait(None)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        if q in self._subs:
            self._subs.remove(q)


_jobs: dict[str, Job] = {}


def get(job_id: str) -> Job | None:
    return _jobs.get(job_id)


def active(kind: str | None = None) -> list[Job]:
    return [j for j in _jobs.values() if j.status not in TERMINAL and (kind is None or j.kind == kind)]


def start(job: Job, fn: Callable[[Job], Awaitable[dict | None]]) -> Job:
    _jobs[job.id] = job
    # forget old finished jobs
    for jid, j in list(_jobs.items()):
        if j.finished and time.time() - j.finished > 3600:
            _jobs.pop(jid, None)

    async def runner():
        job.status = "running"
        job.update(stage="starting")
        try:
            result = await fn(job)
            if job.cancel_event.is_set():
                job.finish("cancelled", error="Cancelled")
            else:
                job.finish("success", result=result or {})
        except Cancelled:
            job.finish("cancelled", error="Cancelled")
        except asyncio.CancelledError:
            job.finish("cancelled", error="Cancelled")
        except Exception as exc:  # report everything to the UI
            job.add_log(traceback.format_exc())
            job.finish("failed", error=str(exc) or exc.__class__.__name__)

    job.task = asyncio.get_running_loop().create_task(runner())
    return job


async def sse(job: Job):
    q = job.subscribe()
    try:
        while True:
            try:
                item = await asyncio.wait_for(q.get(), timeout=15)
            except TimeoutError:
                yield ": keep-alive\n\n"
                continue
            if item is None:
                yield "event: end\ndata: {}\n\n"
                break
            yield f"data: {json.dumps(item)}\n\n"
    finally:
        job.unsubscribe(q)
