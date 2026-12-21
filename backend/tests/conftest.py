import os
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from taskhub import clock  # noqa: E402
from taskhub.config import Config  # noqa: E402

TOKEN = "test-token"


def make_cfg(tmp_path, dev=True) -> Config:
    return Config(db_path=str(tmp_path / "t.sqlite3"), mcp_token=TOKEN, static_dir=tmp_path / "nostatic",
                  default_tz="Asia/Yekaterinburg", scheduler=False, allowed_hosts=(), dev=dev)


@pytest.fixture
def app(tmp_path):
    from taskhub.app import create_app

    return create_app(make_cfg(tmp_path))


@pytest.fixture
def client(app):
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        yield c
    from zoneinfo import ZoneInfo

    clock.set_today(ZoneInfo("Asia/Yekaterinburg"), None)


@pytest.fixture
def db(app):
    s = app.state.sessionmaker()
    yield s
    s.close()


@pytest.fixture
def today(client) -> date:
    return date.fromisoformat(client.get("/api/counts").json()["today"])
