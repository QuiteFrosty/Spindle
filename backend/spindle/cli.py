"""`spindle` command: start the local server and open the app in a browser."""

from __future__ import annotations

import argparse
import threading
import webbrowser


def main() -> None:
    import uvicorn

    ap = argparse.ArgumentParser(prog="spindle", description="Spindle: burn it, design it, shelve it.")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--reload", action="store_true", help="auto-reload on code changes (development)")
    args = ap.parse_args()
    url = f"http://{args.host}:{args.port}/"
    if not args.no_browser:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    print(f"Spindle is running at {url}  (Ctrl+C to stop)")
    uvicorn.run("spindle.main:app", host=args.host, port=args.port, reload=args.reload, log_level="warning")


if __name__ == "__main__":
    main()
