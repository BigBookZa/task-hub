"""Напоминание ко времени: за N минут до начала, один раз на задачу, день и время. Часы ставит фикстура at."""
from datetime import timedelta

import pytest

from taskhub.models import Notice, utcnow
from taskhub.notices import MAX_ATTEMPTS, send_due
from taskhub.reminders import dur


def task(c, day, time="15:30", title="Созвон с провайдером", **kw):
    r = c.post("/api/tasks", json={"title": title, "day": day.isoformat(), "time": time, **kw})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def tick(hclient, fake_hermes, at):
    """Поставить часы, пройти очередь и вернуть, что пришло в Telegram за этот проход. Дайджесты выключены."""
    hclient.patch("/api/settings", json={"digest_morning_on": False, "digest_evening_on": False})

    def go(hhmm: str, days: int = 0) -> list[str]:
        at(hhmm, days)
        was = len(fake_hermes.STATE["webhooks"])
        assert hclient.post("/api/dev/notices").status_code == 200
        return fake_hermes.STATE["webhooks"][was:]

    return go


def test_ten_minutes_before_once(hclient, tick, at):
    t = task(hclient, at("09:00"), estimate_min=20)
    assert tick("15:19") == []
    assert tick("15:20") == ["15:30 — Созвон с провайдером, 20 мин"]
    assert tick("15:21") == [] and tick("15:29") == []
    # видно и в чате задачи — вместе с тем, ушло ли
    notes = [i for i in hclient.get("/api/chat", params={"task_id": t["id"]}).json()["items"] if i["kind"] == "notice"]
    assert [n["text"] for n in notes] == ["15:30 — Созвон с провайдером, 20 мин"] and notes[0]["sent_at"]


def test_lead_from_settings(hclient, tick, at):
    task(hclient, at("09:00"))
    assert hclient.get("/api/settings").json()["remind_min"] == 10
    hclient.patch("/api/settings", json={"remind_min": 0})
    assert tick("15:25") == []
    hclient.patch("/api/settings", json={"remind_min": 60})
    assert tick("14:29") == [] and tick("14:30") == ["15:30 — Созвон с провайдером"]
    for bad in (-1, 500, "10", True):
        assert hclient.patch("/api/settings", json={"remind_min": bad}).status_code == 400


def test_moved_task_reminds_again(hclient, tick, at):
    t = task(hclient, at("09:00"))
    assert len(tick("15:20")) == 1
    hclient.patch(f"/api/tasks/{t['id']}", json={"time": "16:00"})
    assert tick("15:25") == [] and tick("15:50") == ["16:00 — Созвон с провайдером"]
    # перенесли на завтра в то же время — это другой день
    d = at("15:55") + timedelta(days=1)
    hclient.patch(f"/api/tasks/{t['id']}", json={"day": d.isoformat()})
    assert tick("15:56") == [] and tick("15:50", 1) == ["16:00 — Созвон с провайдером"]


def test_not_for_done_archived_backlog_and_untimed(hclient, tick, at):
    d = at("09:00")
    done, gone, back = (task(hclient, d, title=x) for x in ("Готово", "В архив", "В беклог"))
    hclient.post("/api/tasks", json={"title": "Без времени", "day": d.isoformat(), "part": "day"})
    task(hclient, d + timedelta(days=1), title="Завтра")
    assert hclient.post(f"/api/tasks/{done['id']}/complete", json={}).status_code == 200
    assert hclient.post(f"/api/tasks/{gone['id']}/archive", json={}).status_code == 200
    assert hclient.post(f"/api/tasks/{back['id']}/backlog", json={}).status_code == 200
    task(hclient, d, title="Осталась")
    assert tick("15:20") == ["15:30 — Осталась"]


def test_started_task_is_too_late(hclient, happ, tick, at):
    task(hclient, at("09:00"))
    assert tick("15:30") == [] and tick("15:31") == []
    with happ.state.sessionmaker() as db:
        assert db.query(Notice).count() == 0  # и в чате задачи нет «не ушло»


def test_created_just_before_start(hclient, tick, at):
    task(hclient, at("15:27"))
    assert tick("15:28") == ["15:30 — Созвон с провайдером"]


def test_several_days_remind_every_day(hclient, tick, at):
    d = at("09:00")
    task(hclient, d, "10:00", "Прогреть аккаунты", until_day=(d + timedelta(days=1)).isoformat())
    assert tick("09:50") == ["10:00 — Прогреть аккаунты"]
    assert tick("09:50", 1) == ["10:00 — Прогреть аккаунты"]
    assert tick("09:50", 2) == []


def test_just_after_midnight_reminds_the_day_before(hclient, tick, at):
    task(hclient, at("20:00") + timedelta(days=1), "00:05", "Сменить прокси")
    assert tick("23:54") == [] and tick("23:55") == ["00:05 — Сменить прокси"]
    assert tick("00:01", 1) == []


def test_quiet_hours_do_not_hold_reminder(hclient, tick, at):
    task(hclient, at("09:00"))
    a, b = (hclient.post("/api/tasks", json={"title": x, "day": at("09:00").isoformat()}).json() for x in ("Шаг 1", "Шаг 2"))
    hclient.post("/api/links", json={"blocker_id": a["id"], "blocked_id": b["id"], "hard": True})
    hclient.patch("/api/settings", json={"quiet": ["15:00", "16:00"]})
    at("15:20")
    hclient.post(f"/api/tasks/{a['id']}/complete", json={})  # «Можно начинать» ждёт конца тихих часов
    assert tick("15:20") == ["15:30 — Созвон с провайдером"]


def test_waiting_task_says_what_it_waits_for(hclient, tick, at):
    d = at("09:00")
    t = task(hclient, d, estimate_min=90)
    for x in ("Подготовить вопросы", "Найти договор"):
        b = hclient.post("/api/tasks", json={"title": x, "day": d.isoformat()}).json()
        hclient.post("/api/links", json={"blocker_id": b["id"], "blocked_id": t["id"], "hard": True})
    assert tick("15:20") == ["15:30 — Созвон с провайдером, 1 ч 30 мин\nЖдёт «Подготовить вопросы» и ещё 1"]


def test_two_tasks_at_the_same_time(hclient, tick, at):
    d = at("09:00")
    task(hclient, d, title="Первая")
    task(hclient, d, title="Вторая")
    assert tick("15:20") == ["15:30 — Первая", "15:30 — Вторая"]


def test_undelivered_reminder_is_not_sent_after_start(hclient, happ, tick, at, fake_hermes):
    t = task(hclient, at("09:00"))
    fake_hermes.STATE["hook_error"] = "Telegram не отвечает"
    assert tick("15:20") == []
    with happ.state.sessionmaker() as db:
        n = db.query(Notice).one()
        assert n.attempts == 1 and "Telegram не отвечает" in n.error
        assert timedelta(minutes=9) < n.until - utcnow() <= timedelta(minutes=10)
        n.due_at = n.until = utcnow() - timedelta(seconds=1)  # пришло время повтора, а дело уже началось
        db.commit()
    fake_hermes.STATE["hook_error"] = ""
    assert send_due(happ.state.sessionmaker, happ.state.hermes) == 0 and fake_hermes.STATE["webhooks"] == []
    with happ.state.sessionmaker() as db:
        n = db.query(Notice).one()
        assert n.attempts == MAX_ATTEMPTS and "Telegram не отвечает" in n.error and n.task_id == t["id"]


@pytest.mark.parametrize("minutes, out", [(5, "5 мин"), (60, "1 ч"), (80, "1 ч 20 мин")])
def test_dur(minutes, out):
    assert dur(minutes) == out
