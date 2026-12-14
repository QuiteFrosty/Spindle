"""Build the packaged Spindle app for the current system.

    python packaging/build.py [--version 1.2.3] [--ffmpeg DIR] [--skip-frontend] [--smoke]

Steps: build the web app, freeze the backend with PyInstaller (one folder with
Spindle / Spindle.exe, the web app and, if given, FFmpeg), optionally smoke
test it, and pack it as packaging/dist/Spindle-<os>-<arch>.zip or .tar.gz.
Run it with the backend's Python (it needs PyInstaller and the backend deps).
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "packaging"
BUILD = PKG / "build"
DIST = PKG / "dist"
FRONTEND = ROOT / "frontend"
BACKEND = ROOT / "backend"
VERSION_FILE = BACKEND / "spindle" / "_build_version.py"
EXE = ".exe" if sys.platform == "win32" else ""


def log(msg: str) -> None:
    print(f"==> {msg}", flush=True)


def run(cmd: list[str], cwd: Path) -> None:
    log(" ".join(cmd))
    subprocess.run(cmd, cwd=cwd, check=True, shell=sys.platform == "win32")


def platform_tag() -> str:
    osname = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux")
    arch = platform.machine().lower()
    arch = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(arch, arch)
    return f"{osname}-{arch}"


def build_frontend() -> None:
    run(["npm", "ci"], FRONTEND)
    run(["npm", "run", "build"], FRONTEND)


def freeze(ffmpeg_dir: Path | None) -> Path:
    import PyInstaller.__main__

    sys.path.insert(0, str(PKG))
    from make_icons import write_all

    icons = write_all(BUILD / "icons")
    sep = os.pathsep
    args = [
        str(PKG / "launcher.py"),
        "--name", "Spindle",
        "--onedir", "--console", "--noconfirm", "--clean",
        "--distpath", str(BUILD / "out"),
        "--workpath", str(BUILD / "work"),
        "--specpath", str(BUILD),
        "--paths", str(BACKEND),
        "--add-data", f"{FRONTEND / 'dist'}{sep}frontend",
        "--collect-submodules", "spindle",
        "--collect-submodules", "uvicorn",
        "--collect-submodules", "mutagen",
        "--hidden-import", "sqlalchemy.dialects.sqlite",
    ]
    if sys.platform == "win32":
        args += ["--icon", str(icons["ico"])]
    elif sys.platform == "darwin":
        args += ["--icon", str(icons["icns"])]
    if ffmpeg_dir:
        for name in ("ffmpeg", "ffprobe"):
            p = ffmpeg_dir / f"{name}{EXE}"
            if p.exists():
                args += ["--add-binary", f"{p}{sep}bin"]
        for lic in ("LICENSE.txt", "LICENSE"):
            if (ffmpeg_dir / lic).exists():
                args += ["--add-data", f"{ffmpeg_dir / lic}{sep}bin"]
    log("PyInstaller")
    PyInstaller.__main__.run(args)
    return BUILD / "out" / "Spindle"


def smoke(app: Path) -> None:
    """Start the built app, check the API and the web page answer, stop it."""
    exe = app / f"Spindle{EXE}"
    out = subprocess.run([str(exe), "--version"], capture_output=True, text=True, timeout=120)
    log(f"--version: {out.stdout.strip() or out.stderr.strip()}")
    if out.returncode != 0:
        raise SystemExit("smoke test: --version failed")
    env = {**os.environ, "SPINDLE_DATA": str(BUILD / "smoke-data"), "SPINDLE_SIMULATE_BURNER": "1"}
    port = 8765
    proc = subprocess.Popen([str(exe), "--no-browser", "--port", str(port)], env=env)
    try:
        health = None
        for _ in range(90):
            time.sleep(1)
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2) as r:
                    health = json.load(r)
                break
            except Exception:
                if proc.poll() is not None:
                    raise SystemExit(f"smoke test: app exited with {proc.returncode}") from None
        if not health or not health.get("ok"):
            raise SystemExit("smoke test: /api/health did not answer")
        log(f"health: version {health['version']}, ffmpeg {health['tools'].get('ffmpeg')}, "
            f"soxr {health['tools'].get('soxr')}, lame {health['tools'].get('lame')}")
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=5) as r:
            page = r.read().decode("utf-8", "replace")
        if "<title>Spindle</title>" not in page:
            raise SystemExit("smoke test: the web app is not being served")
        log("smoke test passed")
    finally:
        proc.terminate()
        try:
            proc.wait(15)
        except subprocess.TimeoutExpired:
            proc.kill()


def package(app: Path, version: str, has_ffmpeg: bool) -> Path:
    note = ("included with this download." if has_ffmpeg else
            "install it first: macOS `brew install ffmpeg`, Linux `sudo apt install ffmpeg`, "
            "Windows `winget install ffmpeg`.")
    readme = (PKG / "README-FIRST.txt").read_text(encoding="utf-8").format(version=version, ffmpeg_note=note)
    (app / "README-FIRST.txt").write_text(readme, encoding="utf-8", newline="\r\n" if sys.platform == "win32" else "\n")
    for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):  # the licenses travel with every download
        shutil.copyfile(ROOT / name, app / (name if name.endswith(".md") else f"{name}.txt"))
    DIST.mkdir(parents=True, exist_ok=True)
    name = f"Spindle-{platform_tag()}"
    if sys.platform == "win32":
        target = DIST / f"{name}.zip"
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for f in sorted(app.rglob("*")):
                z.write(f, Path("Spindle") / f.relative_to(app))
    else:
        target = DIST / f"{name}.tar.gz"
        with tarfile.open(target, "w:gz", compresslevel=9) as t:
            t.add(app, arcname="Spindle")  # keeps the executable bit
    log(f"wrote {target} ({target.stat().st_size / 1e6:.1f} MB)")
    return target


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--version", default=None, help="version shown in the app (default: from the source)")
    ap.add_argument("--ffmpeg", type=Path, default=None, help="folder holding ffmpeg/ffprobe to bundle")
    ap.add_argument("--skip-frontend", action="store_true", help="reuse frontend/dist")
    ap.add_argument("--smoke", action="store_true", help="start the built app and check it answers")
    args = ap.parse_args()

    if not args.skip_frontend:
        build_frontend()
    if not (FRONTEND / "dist" / "index.html").exists():
        raise SystemExit("frontend/dist is missing: build the frontend first")

    version = (args.version or "").lstrip("v")
    if version:
        VERSION_FILE.write_text(f'VERSION = "{version}"\n', encoding="utf-8")
    try:
        shutil.rmtree(BUILD / "out", ignore_errors=True)
        app = freeze(args.ffmpeg)
    finally:
        VERSION_FILE.unlink(missing_ok=True)
    if args.smoke:
        smoke(app)
    if not version:
        sys.path.insert(0, str(BACKEND))
        from spindle import __version__ as version
    package(app, version, bool(args.ffmpeg))


if __name__ == "__main__":
    main()
