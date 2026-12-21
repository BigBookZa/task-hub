"""Номера не переиспользуются (AUTOINCREMENT, пересборка старой базы) и лишние поля запроса — ошибка 400, а не 500."""
import sqlite3

from conftest import make_cfg


def test_deleted_last_task_number_is_not_reused(client):
    a = client.post("/api/tasks", json={"title": "А"}).json()
    b = client.post("/api/tasks", json={"title": "Б"}).json()
    assert client.delete(f"/api/tasks/{b['id']}").status_code == 200
    c = client.post("/api/tasks", json={"title": "В"}).json()
    assert c["id"] > b["id"] > a["id"]
    # откат удаления возвращает задачу под прежним номером
    group = client.get("/api/journal").json()[1]["group_id"]
    assert client.post(f"/api/journal/{group}/undo", json={}).status_code == 200
    assert client.get(f"/api/tasks/{b['id']}").json()["title"] == "Б"


def test_old_database_is_rebuilt_with_autoincrement(tmp_path):
    from sqlalchemy import create_engine

    from taskhub.db import Base, _autoinc_tables
    from taskhub.app import create_app

    # база «как до исправления»: те же таблицы без AUTOINCREMENT, с данными и внешними ключами
    path = tmp_path / "t.sqlite3"
    for t in _autoinc_tables():
        t.dialect_options["sqlite"]["autoincrement"] = False
    try:
        Base.metadata.create_all(create_engine(f"sqlite:///{path}"))
    finally:
        for t in _autoinc_tables():
            t.dialect_options["sqlite"]["autoincrement"] = True
    con = sqlite3.connect(path)
    assert "AUTOINCREMENT" not in con.execute("SELECT sql FROM sqlite_master WHERE name='task'").fetchone()[0].upper()
    con.close()
    from taskhub.models import ChecklistItem, Task

    with create_engine(f"sqlite:///{path}").begin() as conn:
        conn.execute(Task.__table__.insert().values(id=1, title="Старая", kind="task", state="backlog"))
        conn.execute(Task.__table__.insert().values(id=7, title="Последняя", kind="task", state="backlog"))
        conn.execute(ChecklistItem.__table__.insert().values(id=3, task_id=7, text="Пункт"))

    from fastapi.testclient import TestClient

    with TestClient(create_app(make_cfg(tmp_path))) as c:
        con = sqlite3.connect(path)
        for name in ("task", "checklist_item", "goal", "record"):
            sql = con.execute("SELECT sql FROM sqlite_master WHERE name=?", (name,)).fetchone()[0]
            assert "AUTOINCREMENT" in sql.upper(), name
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
        idx = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='record'")}
        assert "ix_record_registry_id" in idx, idx  # индексы пересозданы
        con.close()
        t7 = c.get("/api/tasks/7").json()
        assert t7["title"] == "Последняя" and t7["items"][0]["text"] == "Пункт"
        assert c.delete("/api/tasks/7").status_code == 200
        new = c.post("/api/tasks", json={"title": "Новая"}).json()
        assert new["id"] == 8  # не 7: счётчик продолжился с max(id)
    # второй запуск ничего не пересобирает
    from taskhub.db import make_engine, rebuild_for_autoincrement

    assert rebuild_for_autoincrement(make_engine(str(path))) == []


def test_unknown_or_missing_fields_are_400(client):
    r = client.post("/api/tasks", json={"title": "Х", "bogus": 1})
    assert r.status_code == 400 and "Неизвестное поле: bogus" in r.json()["error"]
    t = client.post("/api/tasks", json={"title": "Х"}).json()
    r = client.patch(f"/api/tasks/{t['id']}", json={"bogus": 1})
    assert r.status_code == 400
    r = client.post(f"/api/tasks/{t['id']}/items", json={"txt": "опечатка"})
    assert r.status_code == 400 and "txt" in r.json()["error"]
    r = client.post("/api/types", json={})
    assert r.status_code == 400 and "Не хватает поля: name" in r.json()["error"]
    r = client.post("/api/templates", json={"name": "Ш", "wrong": True})
    assert r.status_code == 400


def test_proposal_with_bad_args_reports_field(client):
    from test_mcp import call

    t = client.post("/api/tasks", json={"title": "Х"}).json()
    res = call(client, "propose_changes", title="Плохо",
               changes=[{"tool": "add_checklist_item", "args": {"task_id": t["id"], "txt": "о"}}])["_data"]
    r = client.post(f"/api/proposals/{res['proposal_id']}/accept", json={})
    assert r.status_code == 400 and "txt" in r.json()["error"]
