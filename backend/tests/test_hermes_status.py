"""Строка состояния Гермеса: события плагина → дела с человеческими словами, важность, «Готово», связь, «Остановить»."""
import httpx

from conftest import TOKEN
from taskhub import activity as A
from taskhub import services as S

AUTH = {"authorization": f"Bearer {TOKEN}"}


def ev(client, *events):
    r = client.post("/api/hermes/events", json={"events": list(events)}, headers=AUTH)
    assert r.status_code == 200, r.text
    assert r.json()["ok"], r.json()
    return client.get("/api/hermes/status").json()


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def fake_clock(app) -> Clock:
    c = Clock()
    app.state.activity._clock = c
    return c


def task_with_item(client, title="Подготовить 20 аккаунтов"):
    t = client.post("/api/tasks", json={"title": title}).json()
    it = client.post(f"/api/tasks/{t['id']}/items", json={"text": "Завести 8 почт"}).json()["items"][0]
    return t, it


def test_events_need_token(client):
    assert client.post("/api/hermes/events", json={"type": "hello"}).status_code == 401
    assert client.post("/api/hermes/events", json={"type": "hello"}, headers={"authorization": "Bearer nope"}).status_code == 401
    st = client.get("/api/hermes/status").json()
    assert st["connected"] is False and st["jobs"] == []
    assert client.post("/api/hermes/events", json={"type": "hello"}, headers=AUTH).json()["ok"]
    assert client.get("/api/hermes/status").json()["connected"] is True


def test_bad_events_reported(client):
    r = client.post("/api/hermes/events", json={"events": [{"type": "state", "job": "j", "state": "dance"},
                                                           {"type": "boom", "job": "j"}, {"type": "state"}]}, headers=AUTH).json()
    assert not r["ok"] and len(r["errors"]) == 3


def test_states_in_human_words(client):
    t, it = task_with_item(client)
    st = ev(client, {"type": "start", "job": "tg1", "source": "telegram", "title": "прокси готовы"})
    j = st["jobs"][0]
    assert j["state"] == "think" and j["what"] == "Разбирает сообщение «прокси готовы» из Telegram"
    assert j["source"] == "telegram" and j["can_stop"] is False and j["stop_note"] == "из Telegram не остановить"

    st = ev(client, {"type": "state", "job": "tg1", "state": "work", "tool": "mcp_taskhub_check_item",
                     "args": {"item_id": it["id"], "done": True}})
    j = st["jobs"][0]
    assert j["what"] == "Отмечает пункты чек-листа в «Подготовить 20 аккаунтов»"
    assert j["task_id"] == t["id"] and j["link"] == f"/task/{t['id']}"
    assert "check_item" not in j["what"] and "mcp" not in j["what"]

    st = ev(client, {"type": "state", "job": "tg1", "state": "work", "tool": "web_search", "args": {"query": "x"}})
    assert st["jobs"][0]["what"] == "Ищет в интернете"
    st = ev(client, {"type": "state", "job": "tg1", "state": "work", "tool": "some_new_tool"})
    assert st["jobs"][0]["what"] == "Работает над делом"
    st = ev(client, {"type": "state", "job": "tg1", "state": "work", "tool": "mcp_taskhub_create_task",
                     "args": {"title": "Оплатить VPS"}})
    assert st["jobs"][0]["what"] == "Создаёт задачу «Оплатить VPS»"
    st = ev(client, {"type": "state", "job": "tg1", "state": "work", "tool": "mcp_taskhub_complete_task",
                     "args": {"task_id": 99999}})
    assert st["jobs"][0]["what"] == "Отмечает готовой"  # задачи нет — без висящего хвоста

    st = ev(client, {"type": "start", "job": "chat1", "source": "chat", "task_id": t["id"], "run_id": "run_1"},
            {"type": "state", "job": "chat1", "state": "write"})
    chat = next(x for x in st["jobs"] if x["id"] == "chat1")
    assert chat["what"] == "в чате задачи «Подготовить 20 аккаунтов»"

    st = ev(client, {"type": "start", "job": "cron1", "source": "schedule", "title": "Утренний дайджест", "cron_id": "c1"})
    cron = next(x for x in st["jobs"] if x["id"] == "cron1")
    assert cron["what"] == "Готовит «Утренний дайджест»"


def test_priority_order(app, client):
    c = fake_clock(app)
    ev(client, {"type": "start", "job": "think", "source": "telegram", "title": "a"})
    c.t += 1
    ev(client, {"type": "start", "job": "write", "source": "api"}, {"type": "state", "job": "write", "state": "write"})
    c.t += 1
    ev(client, {"type": "start", "job": "work", "source": "api"}, {"type": "state", "job": "work", "state": "work", "tool": "terminal"})
    ev(client, {"type": "start", "job": "wait1", "source": "api"}, {"type": "state", "job": "wait1", "state": "wait", "what": "Удалить 3 файла?"})
    import time as _t
    _t.sleep(1.1)  # второе «ждёт вас» начало ждать позже — должно стоять после первого
    ev(client, {"type": "start", "job": "wait2", "source": "api"}, {"type": "state", "job": "wait2", "state": "wait"})
    st = ev(client, {"type": "start", "job": "err", "source": "api"}, {"type": "end", "job": "err", "ok": False, "error": "задача уже закрыта"})
    assert [j["id"] for j in st["jobs"]] == ["err", "wait1", "wait2", "work", "write", "think"]
    assert st["jobs"][0]["what"] == "задача уже закрыта"
    assert st["jobs"][1]["what"] == "Удалить 3 файла?"


def test_done_shows_past_and_expires(app, client, db):
    c = fake_clock(app)
    t, it = task_with_item(client)
    ev(client, {"type": "start", "job": "j", "source": "chat", "task_id": t["id"]},
       {"type": "state", "job": "j", "state": "work", "tool": "mcp_taskhub_check_item", "args": {"item_id": it["id"]}})
    S.check_item(db, S.Who("hermes", "mcp", "check_item"), it["id"], True)  # то, что Гермес сделал за дело
    db.commit()
    st = ev(client, {"type": "end", "job": "j", "ok": True})
    j = st["jobs"][0]
    assert j["state"] == "done" and j["what"] == "Отметил пункты чек-листа в «Подготовить 20 аккаунтов»"
    assert len(j["groups"]) == 1 and j["can_stop"] is False
    assert st["last"]["summary"]  # «последнее» для тихой строки
    c.t += A.DONE_SEC - 1
    assert client.get("/api/hermes/status").json()["jobs"]
    c.t += 2
    assert client.get("/api/hermes/status").json()["jobs"] == []


def test_done_prefers_last_change(client):
    """Живая проба: Гермес создал задачу, добавил пункты и напоследок прочитал её — «Готово» про изменение, не про чтение."""
    t, it = task_with_item(client)
    st = ev(client, {"type": "start", "job": "c", "source": "cli"},
            {"type": "state", "job": "c", "state": "work", "tool": "mcp_taskhub_add_checklist_item", "args": {"task_id": t["id"]}},
            {"type": "state", "job": "c", "state": "work", "tool": "mcp_taskhub_get_task", "args": {"task_id": t["id"]}},
            {"type": "end", "job": "c", "ok": True})
    assert st["jobs"][0]["what"] == "Добавил пункты чек-листа в «Подготовить 20 аккаунтов»"
    st = ev(client, {"type": "start", "job": "r", "source": "cli"},
            {"type": "state", "job": "r", "state": "work", "tool": "mcp_taskhub_day_plan"},
            {"type": "end", "job": "r", "ok": True})
    assert next(j for j in st["jobs"] if j["id"] == "r")["what"] == "Посмотрел план дня"  # одни чтения — последнее чтение
    # живая проба cron: сначала служебный tool_describe, потом day_plan — «Готово» не «Поработал над делом»
    st = ev(client, {"type": "start", "job": "cr", "source": "schedule", "title": "Проба"},
            {"type": "state", "job": "cr", "state": "work", "tool": "tool_describe"},
            {"type": "state", "job": "cr", "state": "work", "tool": "mcp__taskhub__day_plan"},
            {"type": "end", "job": "cr", "ok": True})
    assert next(j for j in st["jobs"] if j["id"] == "cr")["what"] == "Посмотрел план дня"
    st = ev(client, {"type": "start", "job": "u", "source": "cli"},
            {"type": "state", "job": "u", "state": "work", "tool": "mcp__taskhub__create_task", "args": {"title": "Оплатить VPS"}},
            {"type": "state", "job": "u", "state": "work", "tool": "some_new_tool"},
            {"type": "end", "job": "u", "ok": True})
    assert next(j for j in st["jobs"] if j["id"] == "u")["what"] == "Создал задачу «Оплатить VPS»"
    # живая проба чата: Гермес только поискал инструмент и ответил — в «Готово» не «Поискал нужный инструмент»
    st = ev(client, {"type": "start", "job": "s", "source": "telegram", "title": "разбей задачу"},
            {"type": "state", "job": "s", "state": "work", "tool": "tool_search"},
            {"type": "end", "job": "s", "ok": True})
    assert next(j for j in st["jobs"] if j["id"] == "s")["what"] == "Ответил в Telegram"
    # живая проба 21.12.2026: вопрос в общем чате без действий — не «Дело закончено»
    st = ev(client, {"type": "start", "job": "m", "source": "cli", "title": "какую модель ты используешь?"},
            {"type": "end", "job": "m", "ok": True})
    assert next(j for j in st["jobs"] if j["id"] == "m")["what"] == "Ответил на сообщение"
    # то же в общем чате панели (сессия привязана без задачи)
    client.app.state.activity.bind("taskhub-main-0001", None)
    st = ev(client, {"type": "start", "job": "g", "source": "api", "session_id": "taskhub-main-0001", "title": "привет"},
            {"type": "end", "job": "g", "ok": True})
    j = next(j for j in st["jobs"] if j["id"] == "g")
    assert j["source"] == "chat" and j["what"] == "Ответил в общем чате"


def test_error_stays_until_dismissed(app, client):
    c = fake_clock(app)
    ev(client, {"type": "start", "job": "e", "source": "telegram"}, {"type": "end", "job": "e", "ok": False, "error": "нет связи"})
    c.t += 600
    ev(client, {"type": "hello"})
    st = client.get("/api/hermes/status").json()
    assert [j["state"] for j in st["jobs"]] == ["error"]
    assert client.post("/api/hermes/jobs/e/dismiss").json()["ok"] is True
    assert client.get("/api/hermes/status").json()["jobs"] == []


def test_offline_drops_live_jobs(app, client):
    c = fake_clock(app)
    ev(client, {"type": "start", "job": "live", "source": "api"},
       {"type": "start", "job": "bad", "source": "api"}, {"type": "end", "job": "bad", "ok": False, "error": "x"})
    c.t += A.ONLINE_SEC + 1
    st = client.get("/api/hermes/status").json()
    assert st["connected"] is False
    assert [j["id"] for j in st["jobs"]] == ["bad"]


def test_stale_job_dropped(app, client):
    c = fake_clock(app)
    ev(client, {"type": "start", "job": "lost", "source": "api"})
    c.t += A.STALE_SEC + 1
    ev(client, {"type": "hello"})
    assert client.get("/api/hermes/status").json()["jobs"] == []


def test_stop(app, client, monkeypatch):
    ev(client, {"type": "start", "job": "tg", "source": "telegram"},
       {"type": "start", "job": "chat", "source": "chat", "run_id": "run_7"},
       {"type": "start", "job": "cron", "source": "schedule", "cron_id": "job_3"})
    r = client.post("/api/hermes/jobs/tg/stop")
    assert r.status_code == 409 and "Telegram" in r.json()["error"]
    assert client.post("/api/hermes/jobs/chat/stop").status_code == 409  # адрес Hermes не задан
    assert client.post("/api/hermes/jobs/nope/stop").status_code == 404

    cfg = app.state.cfg
    object.__setattr__(cfg, "hermes_url", "http://hermes:8642")
    object.__setattr__(cfg, "hermes_key", "k1")
    object.__setattr__(cfg, "hermes_dashboard_url", "http://hermes:9119")
    calls = []

    def fake_post(url, headers=None, timeout=None):
        calls.append((url, headers))
        return httpx.Response(200, json={"ok": True})

    monkeypatch.setattr(httpx, "post", fake_post)
    st = client.get("/api/hermes/status").json()
    assert {j["id"]: j["can_stop"] for j in st["jobs"]} == {"tg": False, "chat": True, "cron": True}
    assert client.post("/api/hermes/jobs/chat/stop").json()["ok"]
    assert client.post("/api/hermes/jobs/cron/stop").json()["ok"]
    assert calls == [("http://hermes:8642/v1/runs/run_7/stop", {"authorization": "Bearer k1"}),
                     ("http://hermes:9119/api/cron/jobs/job_3/cancel", {"authorization": "Bearer k1"})]

    monkeypatch.setattr(httpx, "post", lambda *a, **k: httpx.Response(500))
    assert client.post("/api/hermes/jobs/chat/stop").status_code == 502


def test_tool_name_prefixes():
    assert A.taskhub_tool("check_item") == "check_item"
    assert A.taskhub_tool("mcp_taskhub_check_item") == "check_item"
    assert A.taskhub_tool("taskhub__add_checklist_item") == "add_checklist_item"
    assert A.taskhub_tool("terminal") is None
    assert A.hermes_words("browser_navigate") == "Работает в браузере"
