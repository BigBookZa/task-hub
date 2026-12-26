"""Этап 6: чаты по областям через поддельный Hermes — общий чат дня, разделы и объекты, «Новый разговор»,
прошлые разговоры только для чтения, 7 дней тишины, лента только своего разговора, обстановка вместо правил."""
from datetime import timedelta

from conftest import make_cfg
from test_chat import events_of
from test_mcp import call, events


def turn(client, scope, text):
    r = client.post("/api/chat", json={"scope": scope, "text": text})
    assert r.status_code == 200, r.text
    ev = events_of(client.get("/api/chat/stream", params={"scope": scope}).text)
    assert ev[-1]["t"] == "done" and ev[-1]["ok"] is True, ev
    return r.json()["session_id"]


def goal(client, name="Английский до B1"):
    r = client.post("/api/goals", json={"name": name, "kind": "level", "target": 1, "source": {"type": "manual"}})
    assert r.status_code == 200, r.text
    return r.json()


def threads_db(app):
    from taskhub.models import ChatThread

    db = app.state.sessionmaker()
    return db, ChatThread


def test_object_chat_new_and_past(hclient, fake_hermes):
    g = goal(hclient)
    sc = f"goal:{g['id']}"
    sid = turn(hclient, sc, "как успеть к сентябрю?")
    assert sid.startswith(f"taskhub-goal-{g['id']}-")
    system = fake_hermes.STATE["calls"][-1]["system"]
    assert f"goal_id={g['id']}" in system and "Настройки пользователя" in system and "Сегодня" in system
    h = hclient.get("/api/chat", params={"scope": sc}).json()
    assert h["scope"]["label"] == "Цель" and h["scope"]["name"] == "Английский до B1" and h["scope"]["link"] == f"/goals/{g['id']}"
    assert h["read_only"] is False and h["thread"]["current"] is True and h["thread"]["msgs"] == 2
    assert [i["text"] for i in h["items"] if i["kind"] == "msg"][0] == "как успеть к сентябрю?"
    old_id = h["thread"]["id"]
    # «Новый разговор»: лента пустая, прошлый — в списке
    assert hclient.post("/api/chat/new", json={"scope": sc}).json()["closed"] == old_id
    h = hclient.get("/api/chat", params={"scope": sc}).json()
    assert h["thread"] is None and h["items"] == [] and h["past"] is True and h["read_only"] is False
    th = hclient.get("/api/chat/threads", params={"scope": sc}).json()["threads"]
    assert [(t["id"], t["title"], t["current"]) for t in th] == [(old_id, "как успеть к сентябрю?", False)]
    assert th[0]["label"].startswith("Сегодня, ")
    # прошлый разговор — только чтение, писать в него нельзя
    past = hclient.get("/api/chat", params={"scope": sc, "thread": old_id}).json()
    assert past["read_only"] is True and past["busy"] is False
    assert [i["text"] for i in past["items"] if i["kind"] == "msg"] == ["как успеть к сентябрю?", "Принял: как успеть к сентябрю?."]
    r = hclient.post("/api/chat", json={"scope": sc, "thread": old_id, "text": "ещё"})
    assert r.status_code == 409 and "только для чтения" in r.json()["error"]
    # новый разговор — новая сессия Hermes
    sid2 = turn(hclient, sc, "начнём заново")
    assert sid2 != sid
    th = hclient.get("/api/chat/threads", params={"scope": sc}).json()["threads"]
    assert [t["current"] for t in th] == [True, False]
    # ошибки области
    assert hclient.get("/api/chat", params={"scope": "goal:x"}).status_code == 400
    assert hclient.get("/api/chat", params={"scope": "goal:999"}).status_code == 404
    assert hclient.get("/api/chat", params={"scope": sc, "thread": 999}).status_code == 404


def test_sections_have_own_sessions(hclient, fake_hermes):
    sids = {sc: turn(hclient, sc, "привет") for sc in ("day", "goals", "kb", "registries", "pipeline")}
    assert len(set(sids.values())) == 5
    assert sids["day"].startswith("taskhub-day-") and sids["kb"].startswith("taskhub-kb-")
    h = hclient.get("/api/chat", params={"scope": "pipeline"}).json()
    assert h["scope"]["label"] == "Конвейер" and h["scope"]["link"] == "/chains"
    day = hclient.get("/api/chat").json()  # без scope — общий чат дня, как раньше
    assert day["scope"]["scope"] == "day" and day["scope"]["label"] == "Общий чат" and ", " in day["scope"]["name"]


def test_day_chat_new_every_morning(hclient, fake_hermes, happ):
    sid = turn(hclient, "day", "что у меня сегодня?")
    db, ChatThread = threads_db(happ)
    th = db.query(ChatThread).filter_by(session_id=sid).one()
    th.day = th.day - timedelta(days=1)
    db.commit()
    db.close()
    h = hclient.get("/api/chat").json()
    assert h["thread"] is None and h["past"] is True
    th = hclient.get("/api/chat/threads", params={"scope": "day"}).json()["threads"]
    assert th[0]["label"].startswith("Вчера, ") and th[0]["current"] is False
    assert turn(hclient, "day", "доброе утро") != sid


def test_quiet_week_starts_new(hclient, fake_hermes, happ):
    sid = turn(hclient, "kb", "какие статьи есть?")
    db, ChatThread = threads_db(happ)
    th = db.query(ChatThread).filter_by(session_id=sid).one()
    th.last_at = th.last_at - timedelta(days=6)
    db.commit()
    assert hclient.get("/api/chat", params={"scope": "kb"}).json()["thread"]["current"] is True  # 6 дней — тот же
    db.refresh(th)
    th.last_at = th.last_at - timedelta(days=2)
    db.commit()
    db.close()
    assert hclient.get("/api/chat", params={"scope": "kb"}).json()["thread"] is None  # 8 дней тишины — новый


def test_feed_only_own_conversation(hclient, fake_hermes, happ):
    from taskhub import services as S
    from taskhub.models import Proposal, utcnow

    g = goal(hclient)
    sid = turn(hclient, "day", "собери день")
    db, ChatThread = threads_db(happ)
    th = db.query(ChatThread).filter_by(session_id=sid).one()
    now = utcnow()
    th.spans = [[S._dt(now - timedelta(seconds=30)), S._dt(now + timedelta(seconds=30))]]
    db.commit()
    # действие Гермеса во время хода общего чата и предложение по цели
    S.create_task(db, S.Who("hermes", "mcp", "create_task"), title="Из чата дня")
    db.add(Proposal(title="Вехи цели", changes=[{"tool": "create_milestone", "args": {}, "label": "Веха"}],
                    goal_id=g["id"], created_at=now - timedelta(hours=1)))
    db.commit()
    day = hclient.get("/api/chat").json()["items"]
    assert any(i["kind"] == "act" and "Из чата дня" in i["group"]["summary"] for i in day), day
    assert not any(i["kind"] == "proposal" for i in day)  # предложение цели — не в общем чате
    goal_items = hclient.get("/api/chat", params={"scope": f"goal:{g['id']}"}).json()["items"]
    assert [i["proposal"]["title"] for i in goal_items if i["kind"] == "proposal"] == ["Вехи цели"]
    assert not any(i["kind"] == "act" for i in goal_items)
    # после «Новый разговор» действие остаётся в прошлом разговоре, в новом его нет
    hclient.post("/api/chat/new", json={"scope": "day"})
    assert not any(i["kind"] == "act" for i in hclient.get("/api/chat").json()["items"])
    past = hclient.get("/api/chat", params={"scope": "day", "thread": th.id}).json()["items"]
    assert any(i["kind"] == "act" for i in past)
    db.close()


def test_day_feed_has_telegram_and_schedule(hclient, fake_hermes):
    """О чём попросили в Telegram или что сделано по расписанию — видно и в чате дня, в других разделах — нет."""
    events(hclient, {"type": "start", "job": "tg", "source": "telegram", "title": "купи прокси"})
    assert not call(hclient, "create_task", title="Купить прокси").get("isError")
    events(hclient, {"type": "end", "job": "tg"}, {"type": "start", "job": "cron", "source": "schedule"})
    assert not call(hclient, "create_task", title="Проверить прокси").get("isError")
    acts = [i["group"] for i in hclient.get("/api/chat").json()["items"] if i["kind"] == "act"]
    assert [(g["source"], g["summary"].split("«")[1][:-1]) for g in acts] == [
        ("telegram", "Купить прокси"), ("schedule", "Проверить прокси")]
    assert not [i for i in hclient.get("/api/chat", params={"scope": "kb"}).json()["items"] if i["kind"] == "act"]


def test_profile_gets_context_only(tmp_path, fake_hermes_url, fake_hermes):
    """Адрес /p/taskhub — правила в файлах профиля: на ходе только обстановка. Разговоры профиля default не видны."""
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from taskhub.app import create_app
    from taskhub.models import ChatThread

    cfg = replace(make_cfg(tmp_path), hermes_url=fake_hermes_url + "/p/taskhub", hermes_key="fake-key")
    app = create_app(cfg)
    db = app.state.sessionmaker()
    db.add(ChatThread(scope="day", session_id="taskhub-day-old-1", base=fake_hermes_url, msgs=4, title="старый"))
    db.commit()
    db.close()
    with TestClient(app) as c:
        assert c.get("/api/chat/threads", params={"scope": "day"}).json()["threads"] == []
        sid = turn(c, "day", "что у меня сегодня?")
        system = fake_hermes.STATE["calls"][-1]["system"]
        assert fake_hermes.STATE["calls"][-1]["session_id"] == sid
        assert "[Task Hub] Сегодня" in system and "общий чат дня" in system and "Настройки пользователя" in system
        assert "Ты — Гермес" not in system and "Мелкие правки" not in system
        th = c.get("/api/chat/threads", params={"scope": "day"}).json()["threads"]
        assert len(th) == 1 and th[0]["title"] == "что у меня сегодня?"


def test_old_thread_table_rebuilt(tmp_path):
    """Старая таблица разговоров (один на задачу, UNIQUE task_id) пересобирается: у задачи бывает несколько разговоров,
    прежний разговор задачи и общий чат становятся областями task:N и day."""
    import sqlite3

    from taskhub.app import create_app
    from taskhub.models import ChatThread

    from taskhub import services as S

    cfg = make_cfg(tmp_path)
    db = create_app(cfg).state.sessionmaker()  # завести схему и задачу
    tid = S.create_task(db, S.ME, title="Старая задача").id
    db.commit()
    db.close()
    con = sqlite3.connect(cfg.db_path)
    con.executescript(f"""
        DROP TABLE chat_thread;
        CREATE TABLE chat_thread (id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, task_id INTEGER,
            session_id VARCHAR(120) NOT NULL, created_at DATETIME NOT NULL, last_at DATETIME, UNIQUE (task_id),
            FOREIGN KEY(task_id) REFERENCES task (id) ON DELETE CASCADE, UNIQUE (session_id));
        INSERT INTO chat_thread (task_id, session_id, created_at) VALUES ({tid}, 'taskhub-task-{tid}-aaaa', '2026-12-20 10:00:00');
        INSERT INTO chat_thread (task_id, session_id, created_at) VALUES (NULL, 'taskhub-main-bbbb', '2026-12-01 10:00:00');
    """)
    con.commit()
    con.close()
    app = create_app(cfg)
    sql = sqlite3.connect(cfg.db_path).execute("SELECT sql FROM sqlite_master WHERE name='chat_thread'").fetchone()[0]
    assert "UNIQUE (task_id)" not in sql and "UNIQUE (session_id)" in sql
    db = app.state.sessionmaker()
    rows = {t.session_id: t for t in db.query(ChatThread)}
    assert rows[f"taskhub-task-{tid}-aaaa"].scope == f"task:{tid}" and rows["taskhub-main-bbbb"].scope == "day"
    assert str(rows["taskhub-main-bbbb"].day) == "2026-12-01"
    db.add(ChatThread(scope=f"task:{tid}", task_id=tid, session_id=f"taskhub-task-{tid}-cccc"))
    db.commit()  # второй разговор той же задачи
    db.close()
