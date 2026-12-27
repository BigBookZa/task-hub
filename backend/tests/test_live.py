"""Экран обновляется сам: номер изменений базы, день и версия — в состоянии Гермеса и его потоке, номер — в ответе на запись."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from zoneinfo import ZoneInfo

from sqlalchemy import text

from taskhub import clock
from taskhub import services as S


def st(client):
    return client.get("/api/hermes/status").json()


def add(client, title="Позвонить"):
    r = client.post("/api/tasks", json={"title": title})
    assert r.status_code == 200, r.text
    return r


def test_write_moves_the_number_and_reading_does_not(client):
    a = st(client)
    for path in ("/api/day", "/api/counts", "/api/settings", "/api/journal", "/api/hermes/status"):
        assert client.get(path).status_code == 200
    assert st(client)["rev"] == a["rev"]
    r = add(client)
    b = st(client)
    assert b["rev"] > a["rev"]
    assert int(r.headers["x-th-rev"]) == b["rev"]  # страница узнаёт в номере свою правку и второй раз не перечитывает
    assert "x-th-rev" not in client.get("/api/day").headers


def test_number_grows_only_after_commit(app):
    """Номер вырос — изменение уже видно другим: иначе страница перечитала бы старое и на нём осталась."""
    SM, rev = app.state.sessionmaker, app.state.rev
    n = rev.n
    with SM() as db:
        db.execute(text("INSERT INTO setting (key, value) VALUES ('live-test', '1')"))
        assert rev.n == n
        db.rollback()
    assert rev.n == n
    with SM() as db:
        db.execute(text("INSERT INTO setting (key, value) VALUES ('live-test', '1')"))
        db.commit()
        assert rev.n == n + 1
    with SM() as db:  # ничего не нашлось — ничего и не изменилось
        db.execute(text("DELETE FROM setting WHERE key = 'no-such'"))
        db.commit()
    assert rev.n == n + 1


def test_login_marks_are_not_changes(app):
    """Отметки входа («был в сети») пишутся от одного чтения — экраны из-за них не перечитываются."""
    rev = app.state.rev
    n = rev.n
    with app.state.sessionmaker() as db:
        db.execute(text("INSERT INTO auth_fail (key, count, first_at) VALUES ('ip:x', 1, '2026-12-27 00:00:00')"))
        db.commit()
    assert rev.n == n


def test_schedule_and_hermes_are_counted(app, client):
    from test_mcp import call  # запись через инструмент Гермеса, а не со страницы

    n = app.state.rev.n
    call(client, "create_task", title="От Гермеса")
    assert app.state.rev.n > n
    client.post("/api/dev/today", json={"day": "2026-12-26"})
    client.post("/api/tasks", json={"title": "Не успел", "day": "2026-12-26"})
    n = app.state.rev.n
    clock.set_today(ZoneInfo("Asia/Yekaterinburg"), date(2026, 12, 27))
    try:
        with app.state.sessionmaker() as db:  # ночной перенос
            assert S.run_carry(db) == 1
            db.commit()
    finally:
        clock.set_today(ZoneInfo("Asia/Yekaterinburg"), None)
    assert app.state.rev.n > n


def test_answer_names_the_action_to_undo(client):
    """«Отменить» в сообщении отменяет своё действие, даже если после него сделали другое."""
    a, b = add(client, "Первая"), add(client, "Вторая")
    ga, gb = a.headers["x-th-did"], b.headers["x-th-did"]
    assert ga != gb
    assert [g["group_id"] for g in client.get("/api/journal?actor=me").json()][:2] == [gb, ga]
    assert client.post(f"/api/journal/{ga}/undo", json={}).status_code == 200
    assert client.get(f"/api/tasks/{a.json()['id']}").status_code == 404
    assert client.get(f"/api/tasks/{b.json()['id']}").status_code == 200
    same = client.patch(f"/api/tasks/{b.json()['id']}", json={"title": "Вторая"})  # ничего не поменялось — отменять нечего
    assert same.status_code == 200 and "x-th-did" not in same.headers


def test_day_and_version(client):
    from taskhub.app import app_version

    assert st(client)["version"] == app_version()
    client.post("/api/dev/today", json={"day": "2026-12-28"})
    try:
        assert st(client)["today"] == "2026-12-28"
    finally:
        client.post("/api/dev/today", json={"day": None})


def test_parallel_writes_are_all_counted(app, client):
    n = app.state.rev.n
    with ThreadPoolExecutor(6) as ex:
        codes = list(ex.map(lambda i: add(client, f"Задача {i}").status_code, range(12)))
    assert codes == [200] * 12
    assert app.state.rev.n >= n + 12


def test_number_survives_restart(tmp_path):
    """После перезапуска номер больше прежнего: открытая страница перечитает данные, а не решит, что всё видела."""
    from conftest import make_cfg
    from taskhub.app import create_app

    a = create_app(make_cfg(tmp_path)).state.rev.n
    b = create_app(make_cfg(tmp_path)).state.rev.n
    assert b > a
