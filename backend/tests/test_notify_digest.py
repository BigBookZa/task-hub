"""Уведомления (Гермес пишет первым) и дайджесты: webhook с подписью, тихие часы, чат освобождённой задачи,
пробное сообщение, сверка заданий Hermes с настройками, текст дайджеста из данных."""
from datetime import datetime, timedelta

from taskhub import clock
from taskhub import services as S
from taskhub.digest import PREFIX
from taskhub.notices import send_due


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


def test_digest_jobs_follow_settings(hclient, happ, fake_hermes):
    # своё задание пользователя не трогаем
    fake_hermes.STATE["jobs"]["aaaaaaaaaaaa"] = {"id": "aaaaaaaaaaaa", "name": "Моё задание", "schedule": {"expr": "0 9 * * *"}}
    st = hclient.post("/api/digest/sync").json()
    assert st["ok"] is True, st
    mine = {j["name"]: j for j in fake_hermes.STATE["jobs"].values() if j["name"].startswith(PREFIX)}
    assert set(mine) == {PREFIX + "Утренний дайджест", PREFIX + "Вечерний дайджест"}
    m = mine[PREFIX + "Утренний дайджест"]
    assert m["schedule"]["expr"] == "30 8 * * *" and m["timezone"] == "Asia/Yekaterinburg" and m["deliver"] == "telegram"
    assert 'kind="morning"' in m["prompt"]
    # поменяли время и выключили вечерний
    happ.state.digests.run_async = lambda: None  # сверяем явно, без фонового потока
    hclient.patch("/api/settings", json={"digest_morning": "07:15", "digest_evening_on": False})
    hclient.post("/api/digest/sync")
    mine = {j["name"]: j for j in fake_hermes.STATE["jobs"].values() if j["name"].startswith(PREFIX)}
    assert list(mine) == [PREFIX + "Утренний дайджест"] and mine[PREFIX + "Утренний дайджест"]["schedule"]["expr"] == "15 7 * * *"
    assert "aaaaaaaaaaaa" in fake_hermes.STATE["jobs"]
    # повторная сверка без изменений — те же задания
    ids = set(fake_hermes.STATE["jobs"])
    hclient.post("/api/digest/sync")
    assert set(fake_hermes.STATE["jobs"]) == ids
    info = hclient.get("/api/hermes/info").json()
    assert info["ok"] and info["version"] == "1.0.8" and info["digests"]["ok"] and len(info["digests"]["jobs"]) == 1


def test_digest_jobs_in_hermes_zone(hclient, happ, fake_hermes):
    """Hermes 0.21 не хранит пояс задания и ведёт расписание по Москве: 08:30 Екатеринбурга → 06:30, 21:00 → 19:00,
    цели (08:45) → 06:45; повторная сверка ничего не меняет."""
    from taskhub.digest import at

    assert at(8, 30, "Asia/Yekaterinburg", "Europe/Moscow") == (6, 30)
    assert at(1, 10, "Asia/Yekaterinburg", "Europe/Moscow") == (23, 10)  # через полночь
    assert at(8, 30, "Asia/Yekaterinburg", "") == (8, 30)
    happ.state.digests.hermes_tz = "Europe/Moscow"
    assert hclient.post("/api/digest/sync").json()["ok"]
    mine = {j["name"]: j for j in fake_hermes.STATE["jobs"].values() if j["name"].startswith(PREFIX)}
    assert mine[PREFIX + "Утренний дайджест"]["schedule"]["expr"] == "30 6 * * *"
    assert mine[PREFIX + "Вечерний дайджест"]["schedule"]["expr"] == "0 19 * * *"
    assert mine[PREFIX + "Утренний дайджест"]["timezone"] == "Europe/Moscow"
    ids = {k: dict(v) for k, v in fake_hermes.STATE["jobs"].items()}
    hclient.post("/api/digest/sync")
    assert {k: dict(v) for k, v in fake_hermes.STATE["jobs"].items()} == ids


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


def test_digest_empty_day(client):
    assert client.get("/api/digest/morning").json()["text"] == "Доброе утро. На сегодня в плане пусто."
