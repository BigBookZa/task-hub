import os
import sys
from datetime import date
from pathlib import Path

import pytest
from sqlalchemy import event
from sqlalchemy.engine import Engine

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from taskhub import clock  # noqa: E402
from taskhub.config import Config  # noqa: E402

TOKEN = "test-token"


@event.listens_for(Engine, "connect")
def _no_fsync(conn, _rec):
    """Только тесты: база каждого теста временная, ждать записи на диск незачем. На жёстком диске это 50 с → 7 с
    на test_core. Рабочая база эту настройку не получает."""
    cur = conn.cursor()
    cur.execute("PRAGMA synchronous=OFF")
    cur.close()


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


@pytest.fixture
def at(monkeypatch):
    """Поставить часы приложения: at("05:30") — в этот час, at("05:30", 1) — завтра. Возвращает день; он всегда один."""
    from datetime import datetime, time, timedelta
    from zoneinfo import ZoneInfo

    tz = ZoneInfo("Asia/Yekaterinburg")

    def put(hhmm: str, days: int = 0) -> date:
        d = date(2027, 3, 10) + timedelta(days=days)
        monkeypatch.setattr(clock, "_shift", datetime.combine(d, time.fromisoformat(hhmm), tzinfo=tz) - datetime.now(tz))
        return d

    return put


# ---------- поддельный Hermes (tests/fake_hermes.py) на настоящем порту ----------

@pytest.fixture(scope="session")
def fake_hermes_url():
    import socket
    import threading
    import time

    import uvicorn

    import fake_hermes

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(fake_hermes.app, host="127.0.0.1", port=port, log_level="warning"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True


@pytest.fixture
def fake_hermes(fake_hermes_url):
    import fake_hermes

    fake_hermes.reset()
    return fake_hermes


@pytest.fixture
def happ(tmp_path, fake_hermes_url, fake_hermes):
    """Task Hub, подключённый к поддельному Hermes."""
    from dataclasses import replace

    from taskhub.app import create_app

    cfg = replace(make_cfg(tmp_path), hermes_url=fake_hermes_url, hermes_key="fake-key",
                  hermes_webhook_url=fake_hermes_url + "/webhooks/taskhub", hermes_webhook_secret="fake-hook-secret")
    return create_app(cfg)


@pytest.fixture
def hclient(happ):
    from fastapi.testclient import TestClient

    with TestClient(happ) as c:
        yield c
