import os
from pathlib import Path

import pytest


@pytest.fixture(scope="session")
def demo_dir(tmp_path_factory) -> Path:
    from spindle.demo import make

    d = tmp_path_factory.mktemp("music")
    make(d, 6, 6.0, seed=3)
    return d


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SPINDLE_DATA", str(tmp_path / "data"))
    monkeypatch.setenv("SPINDLE_SIMULATE_BURNER", "1")
    monkeypatch.setenv("SPINDLE_FRONTEND", str(tmp_path / "nofrontend"))
    from fastapi.testclient import TestClient

    from spindle import db
    from spindle.main import create_app

    db.reset_engine()
    # The server only answers requests addressed to this computer (spindle.security).
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as c:
        yield c
    db.reset_engine()
    os.environ.pop("SPINDLE_DATA", None)
