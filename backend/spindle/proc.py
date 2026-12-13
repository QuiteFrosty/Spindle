"""Run external programs asynchronously, streaming their output line by line."""

from __future__ import annotations

import asyncio
import os
import re
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass

_SPLIT = re.compile(rb"[\r\n]+")


class Cancelled(Exception):
    pass


@dataclass
class Result:
    returncode: int
    output: str


async def run(
    argv: Sequence[str],
    on_line: Callable[[str], None] | None = None,
    cwd: str | None = None,
    cancel: asyncio.Event | None = None,
    stdin_bytes: bytes | None = None,
    keep_lines: int = 4000,
) -> Result:
    """Run `argv`, merging stderr into stdout. Lines are split on \\r as well as \\n
    so progress counters (which rewrite one line) arrive as separate updates."""
    kwargs = {}
    if sys.platform == "win32":
        kwargs["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
    proc = await asyncio.create_subprocess_exec(
        *argv,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        stdin=asyncio.subprocess.PIPE if stdin_bytes is not None else asyncio.subprocess.DEVNULL,
        cwd=cwd,
        env={**os.environ, "LC_ALL": "C"},
        **kwargs,
    )
    lines: list[str] = []

    async def pump():
        buf = b""
        assert proc.stdout is not None
        while True:
            chunk = await proc.stdout.read(4096)
            if not chunk:
                break
            buf += chunk
            parts = _SPLIT.split(buf)
            buf = parts.pop()  # incomplete tail
            for raw in parts:
                line = raw.decode("utf-8", "replace").rstrip()
                if not line:
                    continue
                lines.append(line)
                if len(lines) > keep_lines:
                    del lines[: len(lines) - keep_lines]
                if on_line:
                    on_line(line)
        if buf.strip():
            line = buf.decode("utf-8", "replace").rstrip()
            lines.append(line)
            if on_line:
                on_line(line)

    async def feed():
        if stdin_bytes is not None and proc.stdin:
            proc.stdin.write(stdin_bytes)
            await proc.stdin.drain()
            proc.stdin.close()

    pump_task = asyncio.create_task(pump())
    feed_task = asyncio.create_task(feed())
    wait_task = asyncio.create_task(proc.wait())
    cancel_task = asyncio.create_task(cancel.wait()) if cancel else None
    waiters = {wait_task} | ({cancel_task} if cancel_task else set())
    done, _ = await asyncio.wait(waiters, return_when=asyncio.FIRST_COMPLETED)
    if cancel_task and cancel_task in done and not wait_task.done():
        proc.terminate()
        try:
            await asyncio.wait_for(proc.wait(), 5)
        except TimeoutError:
            proc.kill()
            await proc.wait()
        await pump_task
        raise Cancelled()
    if cancel_task:
        cancel_task.cancel()
    await pump_task
    await feed_task
    return Result(proc.returncode or 0, "\n".join(lines))
