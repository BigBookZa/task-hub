"""Ночная копия базы: раз в сутки после 03:00, 14 дней, отказ — словами; данные из копии возвращаются. Часы ставит at."""
import json
import shutil
import sqlite3
import subprocess
import sys
import time
import zipfile
from collections import namedtuple
from dataclasses import replace
from pathlib import Path

import pytest

from conftest import make_cfg
from taskhub import backup
from taskhub.app import create_app

IMPORT = Path(__file__).resolve().parents[2] / "deploy" / "server" / "import_data.py"
Disk = namedtuple("Disk", "total used free")


@pytest.fixture(autouse=True)
def _no_fsync(monkeypatch):
    monkeypatch.setattr(backup.os, "fsync", lambda _fd: None)  # как в conftest: диск этого ПК медленный, папка временная


@pytest.fixture
def box(client, tmp_path):
    return tmp_path / "backups"


@pytest.fixture
def tick(client, app, at, box):
    """Поставить часы, пройти расписание и вернуть, какие копии прибавились за этот проход."""
    def go(hhmm: str, days: int = 0) -> list[str]:
        at(hhmm, days)
        was = names(box)
        with app.state.sessionmaker() as db:
            try:
                backup.tick(db)
            except backup.BackupError:
                pass
        return sorted(set(names(box)) - set(was))

    return go


def names(box) -> list[str]:
    return sorted(p.name for p in box.iterdir()) if box.is_dir() else []


def full_disk(monkeypatch):
    monkeypatch.setattr(backup.shutil, "disk_usage", lambda _p: Disk(1 << 40, 1 << 40, 300 << 20))


def morning(client) -> str:
    return client.get("/api/digest/morning").json()["text"]


# ---------- расписание ----------

def test_once_a_night(tick):
    assert tick("12:00") == ["night-20270310-120000.zip"]  # копий ещё не было — сразу, не дожидаясь ночи
    assert tick("23:59") == [] and tick("02:59", 1) == []
    assert tick("03:00", 1) == ["night-20270311-030000.zip"]
    assert tick("03:10", 1) == [] and tick("23:50", 1) == []


def test_catches_up_after_downtime(tick):
    tick("03:00")
    assert tick("09:20", 2) == ["night-20270312-092000.zip"]  # ночь 11-го и 12-го сервис не работал
    assert tick("09:30", 2) == []
    assert tick("01:00", 4) == ["night-20270314-010000.zip"]  # включили до трёх ночи — за прошлую ночь
    assert tick("03:00", 4) == ["night-20270314-030000.zip"]


def test_restart_does_not_repeat(tick, tmp_path, at):
    tick("03:00")
    again = create_app(make_cfg(tmp_path))
    at("03:20")
    with again.state.sessionmaker() as db:
        assert backup.tick(db) is False


def test_manual_copy_does_not_cancel_the_night(client, tick, at, box):
    tick("03:00")
    at("00:30", 1)
    r = client.post("/api/backup")
    assert r.status_code == 200 and r.json()["kept"] == 2
    assert tick("03:00", 1) == ["night-20270311-030000.zip"]


def test_scheduler_makes_it(tmp_path):
    from fastapi.testclient import TestClient

    with TestClient(create_app(replace(make_cfg(tmp_path), scheduler=True))) as c:
        for _ in range(100):
            if c.get("/api/backup").json()["last"]:
                break
            time.sleep(0.1)
        assert len([n for n in names(tmp_path / "backups") if n.startswith("night-")]) == 1


# ---------- что внутри ----------

def test_data_comes_back(client, tick, box, tmp_path):
    for t in ("Прогреть домены", "Созвон с провайдером"):
        client.post("/api/tasks", json={"title": t})
    (tmp_path / "files").mkdir()
    (tmp_path / "files" / "20270310-аб-скриншот.png").write_bytes(b"\x89PNG 123")
    (tmp_path / "files" / ".env").write_text("SECRET=1")
    [name] = tick("03:00")
    with zipfile.ZipFile(box / name) as z:
        assert sorted(z.namelist()) == ["files/20270310-аб-скриншот.png", "manifest.json", "taskhub.sqlite3"]
        man = json.loads(z.read("manifest.json"))
    assert man["counts"]["task"] == 2 and man["files"] == 1

    new = tmp_path / "new"  # пустое место: сервер поставлен заново
    new.mkdir()
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(IMPORT), str(box / name), str(new)], capture_output=True, text=True,
                       encoding="utf-8")
    assert "IMPORT OK" in r.stdout, r.stdout + r.stderr
    assert (new / "files" / "20270310-аб-скриншот.png").read_bytes() == b"\x89PNG 123"
    back = create_app(replace(make_cfg(tmp_path), db_path=str(new / "taskhub.sqlite3")))
    from fastapi.testclient import TestClient

    with TestClient(back) as c:
        assert sorted(t["title"] for t in c.get("/api/tasks").json()) == ["Прогреть домены", "Созвон с провайдером"]


def test_unfinished_write_is_not_in_the_copy(client, tick, box, tmp_path):
    client.post("/api/tasks", json={"title": "Записана"})
    w = sqlite3.connect(tmp_path / "t.sqlite3")
    w.execute("begin immediate")
    w.execute("update task set title = 'не записана до конца'")
    [name] = tick("03:00")
    w.rollback()
    w.close()
    with zipfile.ZipFile(box / name) as z:
        z.extract("taskhub.sqlite3", tmp_path / "x")
    c = sqlite3.connect(tmp_path / "x" / "taskhub.sqlite3")
    assert c.execute("select title from task").fetchall() == [("Записана",)]
    c.close()
    assert names(box) == [name]  # ни временных файлов, ни -wal


# ---------- хранение ----------

def test_keeps_fourteen_days(client, tick, at, box):
    box.mkdir()
    for alien in ("pre-1.8.5-20261226-060620.sqlite3", "taskhub-2026-12-21.sqlite3", "night-99999999-000000.zip", "night.zip"):
        (box / alien).write_bytes(b"x")
    for d in range(20):
        tick("03:00", d)
        if d == 17:  # три копии за день — это всё ещё один день
            for hhmm in ("10:00", "11:00", "12:00"):
                at(hhmm, d)
                client.post("/api/backup")
    tick("12:30", 19)  # тем двум из трёх, что раньше полудня, больше двух суток
    client.post("/api/backup")
    left = {n[6:14]: n for n in names(box) if backup.NAME.fullmatch(n) and "9999" not in n}
    assert len(left) == 14 and min(left) == "20270316" and max(left) == "20270329"
    assert [n for n in names(box) if "20270327" in n] == ["night-20270327-120000.zip"]
    left = [n for n in names(box) if backup.NAME.fullmatch(n) and "9999" not in n]
    assert len(left) == 15 and len(names(box)) == 15 + 4  # за последние двое суток — все, чужое не тронуто
    # месяц не работал: прежние копии не пропадают разом из-за возраста
    assert tick("03:00", 60) == ["night-20270509-030000.zip"]
    assert len([n for n in names(box) if n.startswith("night-2027")]) == 14


def test_same_day_copies_thin_out_after_two_days(client, tick, at, box):
    tick("03:00")
    for hhmm in ("10:00", "15:00"):
        at(hhmm)
        client.post("/api/backup")
    assert len(names(box)) == 3
    tick("03:00", 1), tick("03:00", 2)
    assert [n for n in names(box) if "0310" in n] == ["night-20270310-100000.zip", "night-20270310-150000.zip"]
    tick("16:00", 3)
    assert [n for n in names(box) if "0310" in n] == ["night-20270310-150000.zip"]


# ---------- отказ ----------

def test_failure_is_told_and_old_copies_stay(client, tick, box, monkeypatch):
    tick("03:00")
    with monkeypatch.context() as m:
        full_disk(m)
        assert tick("03:00", 1) == [] and names(box) == ["night-20270310-030000.zip"]
        r = client.post("/api/backup")
        assert r.status_code == 500 and r.json()["error"] == "Копия не сделана: мало места на диске, свободно 300 МБ"
        st = client.get("/api/backup").json()
        assert st["error"]["text"] == "мало места на диске, свободно 300 МБ" and st["last"]["at"] == "2027-03-09T22:00:00Z"
    # место освободилось: повтор не чаще раза в час, удача снимает ошибку
    assert tick("03:30", 1) == []
    assert tick("04:05", 1) == ["night-20270311-040500.zip"]
    assert client.get("/api/backup").json()["error"] is None


def test_broken_archive_is_not_a_copy(client, tick, box, monkeypatch):
    real = zipfile.ZipFile.write

    def torn(self, name, arcname=None, *a, **kw):
        if arcname == "taskhub.sqlite3":
            data = bytearray(Path(name).read_bytes())
            data[-1] ^= 1
            return self.writestr(arcname, bytes(data))
        return real(self, name, arcname, *a, **kw)

    monkeypatch.setattr(zipfile.ZipFile, "write", torn)
    assert tick("03:00") == [] and names(box) == []
    assert client.get("/api/backup").json()["error"]["text"] == "архив записался с ошибкой"


def test_morning_digest_tells_only_about_trouble(client, tick, monkeypatch):
    assert "копи" not in morning(client)  # ещё ни одной: сервис только поставили
    tick("03:00")
    assert "копи" not in morning(client)
    full_disk(monkeypatch)
    tick("05:30", 1)
    assert morning(client).splitlines()[-1] == ("Ночная копия базы не сделана: мало места на диске, свободно 300 МБ. "
                                                "Последняя — от 10.03.")
    assert "копи" not in client.get("/api/digest/evening").json()["text"]


def test_silent_scheduler_is_noticed_too(client, tick, at):
    tick("03:00")
    at("03:30", 1)
    assert client.get("/api/backup").json()["late"] is False  # час на саму копию
    at("05:30", 1)
    assert client.get("/api/backup").json()["late"] is True
    assert "Ночная копия базы не сделана. Последняя — от 10.03." in morning(client)


# ---------- копия на ПК ----------

def test_pc_copy(client, tick, at, box):
    [name] = tick("03:00")
    assert client.get("/api/backup").json()["pc"] is None  # ПК не забирал — и говорить не о чем
    (box / "pc.txt").write_text(name + "\n")
    st = client.get("/api/backup").json()["pc"]
    assert st == {"at": "2027-03-09T22:00:00Z", "days": 0, "late": False}
    seen = []
    for d in range(1, 16):
        tick("03:00", d)
        at("05:30", d)
        if "На ПК нет свежей копии базы с 10.03" in morning(client):
            seen.append(d)
    assert seen == [7, 14]  # раз в неделю, а не каждое утро
    for junk in ("", "../../etc/passwd", "night-x.zip"):
        (box / "pc.txt").write_text(junk)
        assert client.get("/api/backup").json()["pc"] is None


def test_status_survives_no_folder(client, box, at):
    at("05:30")
    shutil.rmtree(box, ignore_errors=True)
    assert client.get("/api/backup").json() == {"last": None, "kept": 0, "late": False, "error": None, "pc": None}
