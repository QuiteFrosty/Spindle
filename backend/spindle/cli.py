"""`spindle` command (and the packaged app's entry point): start the local server and open the app."""

from __future__ import annotations

import argparse
import json
import socket
import sys
import threading
import urllib.request
import webbrowser


def _spindle_at(host: str, port: int) -> bool:
    """Is a Spindle server already answering on this port?"""
    try:
        with urllib.request.urlopen(f"http://{host}:{port}/api/health", timeout=1.5) as r:
            return bool(json.load(r).get("ok"))
    except Exception:
        return False


def _port_free(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((host, port))
            return True
        except OSError:
            return False


def _choose_port(host: str, wanted: int, strict: bool) -> tuple[int, bool]:
    """Return (port, already_running). Opening the app twice just reopens the browser."""
    if _spindle_at(host, wanted):
        return wanted, True
    if _port_free(host, wanted) or strict:
        return wanted, False
    for port in range(wanted + 1, wanted + 30):
        if _spindle_at(host, port):
            return port, True
        if _port_free(host, port):
            return port, False
    raise SystemExit(f"No free port between {wanted} and {wanted + 29}. Use --port.")


def main() -> None:
    from . import __version__, config

    ap = argparse.ArgumentParser(prog="spindle", description="Spindle: burn it, design it, shelve it.")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=None, help="default 8000, or the next free port")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--reload", action="store_true", help="auto-reload on code changes (development)")
    ap.add_argument("--version", action="version", version=f"Spindle {__version__}")
    args = ap.parse_args()
    from .security import note_bind_host

    note_bind_host(args.host)  # before the app is created, so a LAN address is accepted

    port, running = _choose_port(args.host, args.port or 8000, strict=args.port is not None)
    url = f"http://{args.host}:{port}/"
    if running:
        print(f"Spindle is already running at {url}")
        if not args.no_browser:
            webbrowser.open(url)
        return

    import uvicorn

    if not args.no_browser:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    print(f"Spindle {__version__} is running at {url}", flush=True)
    print(f"Your discs and settings are saved in {config.data_dir()}", flush=True)
    print("Keep this window open while you use Spindle. Close it (or press Ctrl+C) to quit.", flush=True)
    if config.FROZEN or not args.reload:
        from .main import app  # import directly so the packaged app needs no module lookups

        uvicorn.run(app, host=args.host, port=port, log_level="warning")
    else:
        uvicorn.run("spindle.main:app", host=args.host, port=port, reload=True, log_level="warning")


def run_app() -> None:
    """Entry point of the packaged app: show errors instead of closing the window at once."""
    try:
        main()
    except KeyboardInterrupt:
        pass
    except SystemExit as e:
        if e.code not in (0, None):
            print(e.code if isinstance(e.code, str) else f"Spindle stopped (code {e.code}).")
            _pause()
        raise
    except Exception:
        import traceback

        traceback.print_exc()
        print("\nSpindle could not start. The error above explains why.")
        _pause()
        sys.exit(1)


def _pause() -> None:
    if sys.stdin and sys.stdin.isatty():
        try:
            input("Press Enter to close this window.")
        except EOFError:
            pass


if __name__ == "__main__":
    main()
