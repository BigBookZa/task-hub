"""Уведомления (Гермес пишет первым) и дайджесты: webhook с подписью, тихие часы, чат освобождённой задачи,
пробное сообщение, дайджест в свой час, повторы и причина отказа, задание «Цели» у Hermes, текст из данных."""
import time
from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from taskhub import clock
from taskhub import services as S
from taskhub.digest import LIMIT, PREFIX, at as in_zone
from taskhub.models import Notice, utcnow
from taskhub.notices import MAX_ATTEMPTS, send_due


def chain(client, today):
    a = client.post("/api/tasks", json={"title": "Подготовить 20 аккаунтов", "day": today.isoformat(), "part": "morning"}).json()
    b = client.post("/api/tasks", json={"title": "Зарегистрировать 20 аккаунтов", "day": today.isoformat(), "part": "day"}).json()
    assert client.post("/api/links", json={"blocker_id": a["id"], "blocked_id": b["id"], "hard": True}).status_code == 200
    return a, b


def no_quiet(client):
    client.patch("/api/settings", json={"quiet": ["00:00", "00:00"]})


def test_unblocked_goes_to_telegram_and_task_chat(hclient, happ, fake_hermes, today):
    no_quiet(hclient)
    a, b = chain(hclient, today)
    assert hclient.post(f"/api/tasks/{a['id']}/complete", json={}).status_code == 200
    assert send_due(happ.state.sessionmaker, happ.state.hermes) == 1
    text = "Можно начинать «Зарегистрировать 20 аккаунтов» — в плане на " + today.strftime("%d.%m") + \
           ": шаг «Подготовить 20 аккаунтов» готов."
    assert fake_hermes.STATE["webhooks"] == [text]
    # стартовое сообщение — в чате освобождённой задачи
    notes = [i for i in hclient.get("/api/chat", params={"task_id": b["id"]}).json()["items"] if i["kind"] == "notice"]
    assert [n["text"] for n in notes] == [text] and notes[0]["sent_at"]
    assert send_due(happ.state.sessionmaker, happ.state.hermes) == 0  # не дублирует


def test_notice_off_and_quiet_hours(hclient, happ, fake_hermes, today):
    hclient.patch("/api/settings", json={"notify_unblocked": False})
    a, _ = chain(hclient, today)
    hclient.post(f"/api/tasks/{a['id']}/complete", json={})
    assert send_due(happ.state.sessionmaker, happ.state.hermes) == 0 and fake_hermes.STATE["webhooks"] == []

    # тихие часы вокруг «сейчас» — ждёт их конца
    hclient.patch("/api/settings", json={"notify_unblocked": True})
    with happ.state.sessionmaker() as db:
        now = clock.now(S.tzinfo(db))
    q0, q1 = (now - timedelta(hours=1)).strftime("%H:%M"), (now + timedelta(hours=1)).strftime("%H:%M")
    hclient.patch("/api/settings", json={"quiet": [q0, q1]})
    c, d = (hclient.post("/api/tasks", json={"title": t, "day": today.isoformat()}).json() for t in ("Шаг 1", "Шаг 2"))
    hclient.post("/api/links", json={"blocker_id": c["id"], "blocked_id": d["id"], "hard": True})
    hclient.post(f"/api/tasks/{c['id']}/complete", json={})
    assert send_due(happ.state.sessionmaker, happ.state.hermes) == 0
    note = [i for i in hclient.get("/api/chat", params={"task_id": d["id"]}).json()["items"] if i["kind"] == "notice"][0]
    due = datetime.fromisoformat(note["due_at"].replace("Z", "+00:00"))
    assert timedelta(minutes=50) < due - datetime.now(due.tzinfo) <= timedelta(hours=1, minutes=1)


def test_test_notice_and_bad_signature(hclient, happ, fake_hermes):
    r = hclient.post("/api/notices/test")
    assert r.status_code == 200, r.text
    assert fake_hermes.STATE["webhooks"][0].startswith("Task Hub на связи.")
    happ.state.hermes.webhook_secret = "не тот"
    r = hclient.post("/api/notices/test")
    assert r.status_code == 502 and "401" in r.json()["error"]


# ---------- дайджест в свой час: отправляет сам Task Hub ----------

@pytest.fixture
def tick(hclient, fake_hermes, at):
    """Поставить часы, пройти очередь и вернуть, что пришло в Telegram за этот проход. 05:30 — внутри тихих часов."""
    hclient.patch("/api/settings", json={"digest_morning": "05:30", "digest_evening": "21:00", "quiet": ["23:00", "08:00"]})

    def go(hhmm: str, days: int = 0) -> list[str]:
        at(hhmm, days)
        was = len(fake_hermes.STATE["webhooks"])
        assert hclient.post("/api/dev/notices").status_code == 200
        return fake_hermes.STATE["webhooks"][was:]

    return go


def info(c) -> dict:
    return c.get("/api/hermes/info").json()["digests"]


def test_digest_comes_at_its_hour_once_a_day(hclient, tick, at):
    hclient.post("/api/tasks", json={"title": "Проверить прокси", "day": at("05:00").isoformat(), "part": "morning"})
    assert info(hclient)["morning"] is None
    assert tick("05:29") == []
    got = tick("05:30")
    assert len(got) == 1 and got[0] == "Доброе утро. План на среду, 10 марта — 1 задача.\n· утро: Проверить прокси"
    assert tick("05:31") == [] and tick("11:00") == [] and tick("20:59") == []
    got = tick("21:00")
    assert len(got) == 1 and got[0].startswith("Итог дня: сделано 0 из 1.")
    assert tick("21:01") == [] and tick("00:10", 1) == []
    assert tick("05:30", 1)[0].startswith("Доброе утро.")  # на другой день — снова
    d = info(hclient)
    assert d["morning"]["ok"] and d["evening"]["ok"] and d["morning"]["error"] is None


@pytest.mark.parametrize("hhmm, starts", [("11:29", "Доброе утро"), ("11:31", None), ("22:59", "Итог дня"), ("23:01", None)])
def test_digest_catches_up_but_not_for_long(hclient, tick, hhmm, starts):
    """Сервис не работал в свой час: утренний ещё придёт до 11:30, вечерний — до 23:00."""
    got = tick(hhmm)
    assert [x[:len(starts)] for x in got] == ([starts] if starts else [])
    if not starts:  # пропущенный не остаётся в «Настройках» отказом Telegram
        assert info(hclient)["morning"] is None and info(hclient)["evening"] is None


def test_digest_off_and_moved(hclient, tick):
    hclient.patch("/api/settings", json={"digest_morning_on": False, "digest_evening_on": False})
    assert tick("05:30") == [] and tick("21:00") == []
    hclient.patch("/api/settings", json={"digest_morning_on": True, "digest_morning": "07:15"})
    assert tick("07:14", 1) == [] and len(tick("07:15", 1)) == 1
    hclient.patch("/api/settings", json={"digest_morning": "09:00"})
    assert tick("09:00", 1) == []  # сегодняшний уже был


def test_digest_failure_is_visible_and_repeated(hclient, happ, tick, fake_hermes):
    fake_hermes.STATE["hook_error"] = "bot was blocked by the user"
    assert tick("05:30") == []
    m = info(hclient)["morning"]
    assert m["ok"] is False and "bot was blocked by the user" in m["error"]
    assert tick("05:30") == []  # повтор — через минуту, не сразу
    with happ.state.sessionmaker() as db:
        n = db.query(Notice).one()
        assert n.attempts == 1 and timedelta(seconds=50) < n.due_at - utcnow() <= timedelta(minutes=1)
        n.due_at = utcnow()
        db.commit()
    fake_hermes.STATE["hook_error"] = ""
    assert len(tick("05:31")) == 1 and tick("05:33") == []
    assert info(hclient)["morning"]["ok"] is True


def test_gives_up_after_last_attempt(hclient, happ, tick, fake_hermes):
    fake_hermes.STATE["hook_error"] = "нет связи"
    tick("05:30")
    for _ in range(MAX_ATTEMPTS + 2):
        with happ.state.sessionmaker() as db:
            db.query(Notice).one().due_at = utcnow()
            db.commit()
        send_due(happ.state.sessionmaker, happ.state.hermes)
    with happ.state.sessionmaker() as db:
        assert db.query(Notice).one().attempts == MAX_ATTEMPTS
    fake_hermes.STATE["hook_error"] = ""
    assert tick("05:40") == [] and info(hclient)["morning"]["ok"] is False


def test_nothing_piles_up_without_telegram(hclient, happ, tick):
    url, happ.state.hermes.webhook_url = happ.state.hermes.webhook_url, ""
    assert tick("05:30") == []
    with happ.state.sessionmaker() as db:
        assert db.query(Notice).count() == 0
    happ.state.hermes.webhook_url = url
    assert len(tick("05:32")) == 1  # связали — пришёл сегодняшний, один


def test_broken_digest_says_so(tick, monkeypatch):
    def boom(_db, _kind):
        raise ValueError("плохая запись")

    monkeypatch.setattr("taskhub.digest.compose", boom)
    assert tick("05:30") == ["Утренний дайджест не собрался: ошибка в данных. План — в Task Hub."]
    assert tick("05:31") == []


def test_long_digest_fits_telegram(hclient, tick, at):
    d = at("05:00").isoformat()
    for part in ("morning", "day", "evening"):
        for i in range(6):
            hclient.post("/api/tasks", json={"title": f"{part} {i} " + "очень длинное название " * 12, "day": d, "part": part})
    got = tick("05:30")[0]
    assert len(got) <= LIMIT and got.endswith("… остальное — в Task Hub.")


def test_digest_is_not_in_day_chat(hclient, tick):
    assert len(tick("05:30")) == 1
    assert not [i for i in hclient.get("/api/chat", params={"scope": "day"}).json()["items"] if i["kind"] == "notice"]


def test_scheduler_sends_itself_and_restart_does_not_repeat(happ, fake_hermes, at):
    """Не вызовом из теста, а планировщиком: настоящий запуск сервиса, потом ещё один на той же базе."""
    from fastapi.testclient import TestClient

    from taskhub.app import create_app

    d = at("05:31")
    with TestClient(happ) as c:
        c.patch("/api/settings", json={"digest_morning": "05:30"})
        c.post("/api/tasks", json={"title": "Проверить прокси", "day": d.isoformat(), "time": "05:40"})
    assert fake_hermes.STATE["webhooks"] == []  # планировщик выключен
    live = replace(happ.state.cfg, scheduler=True)

    def started(wait: float, want: int) -> list[str]:
        with TestClient(create_app(live)):
            end = time.time() + wait
            while time.time() < end and (not want or len(fake_hermes.STATE["webhooks"]) < want):
                time.sleep(0.05)
        return fake_hermes.STATE["webhooks"]

    got = list(started(8, 2))
    assert len(got) == 2 and got[0].startswith("Доброе утро.") and got[1] == "05:40 — Проверить прокси"
    assert started(1.5, 0) == got


def test_old_database_gets_new_columns(hclient, happ, tick):
    from sqlalchemy import text

    from taskhub.app import create_app

    assert hclient.post("/api/notices/test").status_code == 200
    with happ.state.sessionmaker() as db:
        db.execute(text("ALTER TABLE notice DROP COLUMN key"))  # как в базе 1.8.4
        db.execute(text("ALTER TABLE notice DROP COLUMN until"))
        db.commit()
    app = create_app(happ.state.cfg)
    with app.state.sessionmaker() as db:
        n = db.query(Notice).one()
        assert n.kind == "test" and n.sent_at and n.key is None and n.until is None
    assert len(tick("05:30")) == 1


# ---------- у Гермеса остаётся одно задание — «Цели» ----------

def jobs(fake) -> dict:
    return {j["name"]: j for j in fake.STATE["jobs"].values()}


def test_old_digest_jobs_are_removed_goals_need_no_telegram(hclient, happ, fake_hermes):
    happ.state.digests.run_async = lambda: None  # сверяем явно, без фонового потока
    hclient.patch("/api/settings", json={"digest_morning": "05:30"})
    hclient.post("/api/goals", json={"name": "Посты", "kind": "level", "target": 3})
    # как было на сервере: три задания 1.8.4 с доставкой в Telegram и одно своё у пользователя
    for i, name in enumerate(["Моё задание", PREFIX + "Утренний дайджест", PREFIX + "Вечерний дайджест", PREFIX + "Цели"]):
        fake_hermes.STATE["jobs"][f"j{i}"] = {
            "id": f"j{i}", "name": name, "schedule": {"expr": "45 5 * * *"}, "prompt": "старое", "deliver": "telegram",
            "enabled": True, "last_status": "blocked_config", "last_run_at": "2026-12-25T05:45:00+05:00",
            "last_error": "delivery platform 'telegram' has no gateway credentials configured", "next_run_at": None}
    mine = dict(fake_hermes.STATE["jobs"]["j0"])
    assert hclient.post("/api/digest/sync").json()["ok"] is True
    have = jobs(fake_hermes)
    assert set(have) == {"Моё задание", PREFIX + "Цели"} and have["Моё задание"] == mine
    g = have[PREFIX + "Цели"]
    assert g["id"] == "j3" and g["deliver"] == "local" and g["schedule"]["expr"] == "15 5 * * *"  # до дайджеста
    assert "propose_changes" in g["prompt"] and "[SILENT]" in g["prompt"]
    # прежняя причина («нет Telegram») уже ни о чём: задание ещё не запускалось по-новому
    assert info(hclient)["goals"] == {"on": True, "ok": None, "at": None, "error": None, "next": None}
    # повторная сверка ничего не меняет
    before = {k: dict(v) for k, v in fake_hermes.STATE["jobs"].items()}
    hclient.post("/api/digest/sync")
    assert fake_hermes.STATE["jobs"] == before


def test_goals_job_result_in_settings(hclient, happ, fake_hermes):
    happ.state.digests.run_async = lambda: None
    hclient.post("/api/digest/sync")
    assert info(hclient)["goals"]["on"] is False and jobs(fake_hermes) == {}  # целей нет — задания нет
    hclient.post("/api/goals", json={"name": "Посты", "kind": "level", "target": 3})
    assert info(hclient)["goals"] == {"on": True, "ok": False, "at": None, "next": None,
                                      "error": "задания нет в расписании Гермеса"}
    hclient.post("/api/digest/sync")
    j = jobs(fake_hermes)[PREFIX + "Цели"]
    j.update(last_status="ok", last_run_at="2026-12-27T05:15:09+05:00", next_run_at="2026-12-28T05:15:00+05:00")
    assert info(hclient)["goals"] == {"on": True, "ok": True, "at": "2026-12-27T05:15:09+05:00", "error": None,
                                      "next": "2026-12-28T05:15:00+05:00"}
    j.update(last_status="error", last_error="модель не ответила")
    g = info(hclient)["goals"]
    assert g["ok"] is False and g["error"] == "модель не ответила"
    happ.state.hermes.url = "http://127.0.0.1:9"  # Гермес не отвечает
    g = info(hclient)["goals"]
    assert g["on"] and g["ok"] is False and "не отвечает" in g["error"]


def test_goals_job_in_hermes_zone(hclient, happ, fake_hermes):
    """Hermes 0.21 не хранит пояс задания и ведёт расписание по Москве: 05:15 Екатеринбурга → 03:15."""
    assert in_zone(8, 30, "Asia/Yekaterinburg", "Europe/Moscow") == (6, 30)
    assert in_zone(1, 10, "Asia/Yekaterinburg", "Europe/Moscow") == (23, 10)  # через полночь
    assert in_zone(8, 30, "Asia/Yekaterinburg", "") == (8, 30)
    happ.state.digests.run_async = lambda: None
    happ.state.digests.hermes_tz = "Europe/Moscow"
    hclient.post("/api/goals", json={"name": "Посты", "kind": "level", "target": 3})
    hclient.patch("/api/settings", json={"digest_morning": "05:30"})
    assert hclient.post("/api/digest/sync").json()["ok"]
    j = jobs(fake_hermes)[PREFIX + "Цели"]
    assert j["schedule"]["expr"] == "15 3 * * *" and j["timezone"] == "Europe/Moscow"
    hclient.patch("/api/settings", json={"digest_morning": "00:10"})  # до дайджеста — это ещё вчера
    hclient.post("/api/digest/sync")
    assert jobs(fake_hermes)[PREFIX + "Цели"]["schedule"]["expr"] == "55 21 * * *"


def test_digest_text_from_data(client, today):
    a = client.post("/api/tasks", json={"title": "Проверить пачку прокси", "day": today.isoformat(), "part": "morning", "time": "09:00"}).json()
    b = client.post("/api/tasks", json={"title": "Зарегистрировать 20 аккаунтов", "day": today.isoformat(), "part": "day"}).json()
    client.post("/api/links", json={"blocker_id": a["id"], "blocked_id": b["id"], "hard": True})
    client.post("/api/tasks", json={"title": "Запустить постинг", "day": (today + timedelta(days=1)).isoformat()})
    m = client.get("/api/digest/morning").json()["text"].split("\n")
    assert m[0].startswith("Доброе утро. План на ") and m[0].endswith("— 2 задачи.")
    assert m[1] == "· утро: Проверить пачку прокси (09:00)"
    assert m[2] == "· день: Зарегистрировать 20 аккаунтов — ждёт «Проверить пачку прокси»"
    client.post(f"/api/tasks/{a['id']}/complete", json={})
    e = client.get("/api/digest/evening").json()["text"].split("\n")
    assert e[0] == "Итог дня: сделано 1 из 2."
    assert e[1] == "Готово: «Проверить пачку прокси»."
    assert e[2] == "Не закрыто — в 00:00 уйдёт в «Переносы»: «Зарегистрировать 20 аккаунтов»."
    assert e[3] == "Завтра — 1 задача: «Запустить постинг»."
    assert client.get("/api/digest/weekly").status_code == 400


def test_carried_says_since_when(hclient, happ, at):
    """«Со вчера» — только о вчерашнем; что застряло раньше — с датой, когда было в плане."""
    def line(days: int) -> str:
        at("05:30", days)
        with happ.state.sessionmaker() as db:
            S.run_carry(db)
            db.commit()
        head, tail = hclient.get("/api/digest/morning").json()["text"].split("\n")[1].split(" — ")
        assert tail == "решите в «Переносах»: сегодня, завтра или в беклог."
        return head

    def task(title: str, days: int = 0) -> int:
        return hclient.post("/api/tasks", json={"title": title, "day": at("12:00", days).isoformat()}).json()["id"]

    task("Отчёт")
    call = task("Созвон")
    assert line(1) == "Со вчера не закрыты: «Отчёт», «Созвон»"
    assert hclient.post(f"/api/tasks/{call}/complete", json={}).status_code == 200
    assert line(1) == "Со вчера не закрыта: «Отчёт»"
    assert line(5) == "Не закрыта: «Отчёт» (с 10.03)"
    task("Партия", 5)
    assert line(6) == "Не закрыты: «Отчёт» (с 10.03), «Партия»"


def test_digest_empty_day(client):
    assert client.get("/api/digest/morning").json()["text"] == "Доброе утро. На сегодня в плане пусто."
