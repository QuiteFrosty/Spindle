"""The launcher and config paths used by the packaged app."""

from __future__ import annotations

import socket
import sys

from spindle import cli, config, tools


def test_user_data_dir_per_platform(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    assert config.user_data_dir() == tmp_path / "Roaming" / "Spindle"
    monkeypatch.setattr(sys, "platform", "darwin")
    assert config.user_data_dir().parts[-3:] == ("Library", "Application Support", "Spindle")
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "xdg"))
    assert config.user_data_dir() == tmp_path / "xdg" / "spindle"


def test_packaged_defaults(monkeypatch, tmp_path):
    monkeypatch.delenv("SPINDLE_DATA", raising=False)
    monkeypatch.delenv("SPINDLE_FRONTEND", raising=False)
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path))
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setattr(config, "FROZEN", True)
    monkeypatch.setattr(config, "BUNDLE_DIR", tmp_path / "bundle")
    assert config.data_dir() == (tmp_path / "spindle").resolve()
    assert config.frontend_dist() == tmp_path / "bundle" / "frontend"
    monkeypatch.setattr(config, "FROZEN", False)
    assert config.data_dir() == (config.REPO_ROOT / "data").resolve()


def test_bundled_programs_win_over_path(monkeypatch, tmp_path):
    bindir = tmp_path / "bin"
    bindir.mkdir()
    fake = bindir / ("ffmpeg.exe" if sys.platform == "win32" else "ffmpeg")
    fake.write_text("#!/bin/sh\n")
    fake.chmod(0o755)
    monkeypatch.setattr(config, "BUNDLE_DIR", tmp_path)
    tools.which.cache_clear()
    try:
        assert tools.which("ffmpeg") == str(fake)
    finally:
        tools.which.cache_clear()


def test_choose_port_skips_busy_ports(monkeypatch):
    monkeypatch.setattr(cli, "_spindle_at", lambda host, port: False)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        busy = s.getsockname()[1]
        port, running = cli._choose_port("127.0.0.1", busy, strict=False)
        assert port != busy and not running
        # an explicit --port is respected even if busy (uvicorn then reports the error)
        assert cli._choose_port("127.0.0.1", busy, strict=True) == (busy, False)


def test_choose_port_reuses_a_running_spindle(monkeypatch):
    monkeypatch.setattr(cli, "_spindle_at", lambda host, port: port == 8001)
    monkeypatch.setattr(cli, "_port_free", lambda host, port: False)
    assert cli._choose_port("127.0.0.1", 8000, strict=False) == (8001, True)
