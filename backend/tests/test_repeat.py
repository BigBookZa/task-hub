"""Повтор задачи и «Жду ответа» (1.9.8): следующий раз после «Готово», одна открытая задача, пропуски, откаты."""
from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

import pytest
from test_mcp import call as mcp_call

from taskhub import repeat as R
from taskhub.models import Task

MON = date(2026, 12, 28)  # понедельник
CASES = json.loads((Path(__file__).parents[2] / "e2e/tests/repeat-cases.json").read_text(encoding="utf-8"))["cases"]


@pytest.fixture
def go(client):
    def f(d: date | str) -> None:
        assert client.post("/api/dev/today", json={"day": str(d)}).status_code == 200

    f(MON)
    return f


def post(client, path, body=None, code=200):
    r = client.post(path, json=body or {})
    assert r.status_code == code, r.text
    return r.json()


def new(client, title="Отчёт", day=MON, repeat=None, **kw):
    return post(client, "/api/tasks", {"title": title, "day": str(day) if day else None, "repeat": repeat, **kw})


def opened(client, title="Отчёт") -> list[dict]:
    return [t for t in client.get("/api/tasks").json() if t["title"] == title and t["state"] not in ("done", "archived")]


def get(client, tid):
    return client.get(f"/api/tasks/{tid}").json()


def undo_last(client, tid):
    g = client.get("/api/journal", params={"task_id": tid}).json()[0]["group_id"]
    return client.post(f"/api/journal/{g}/undo", json={})


@pytest.mark.parametrize("at,rule,today,text,nxt", CASES)
def test_table(at, rule, today, text, nxt):
    r = R.clean(rule, date.fromisoformat(at))
    assert (R.text(r), R.after(r, date.fromisoformat(today)).isoformat()) == (text, nxt)


def test_next_appears_after_done(client, go):
    t = new(client, repeat={"every": "week"}, part="morning", time="10:00", estimate_min=30, tag="Отчёты")
    assert t["repeat"]["text"] == "каждый пн" and t["repeat"]["next"] == "2027-01-04"
    top = post(client, f"/api/tasks/{t['id']}/items", {"text": "Собрать цифры", "estimate_min": 10})
    tid = get(client, t["id"])["items"][0]["id"]
    post(client, f"/api/tasks/{t['id']}/items", {"text": "Расходы", "parent_id": tid})
    client.patch(f"/api/items/{tid}", json={"done_note": "сделано"})
    post(client, f"/api/items/{tid}/check", {"done": True})
    done = post(client, f"/api/tasks/{t['id']}/complete")
    assert done["next"]["day"] == "2027-01-04" and top
    (n,) = opened(client)
    n = get(client, n["id"])
    assert (n["day"], n["part"], n["time"], n["estimate_min"], n["tag"], n["state"]) == ("2027-01-04", "morning", "10:00", 30, "Отчёты", "planned")
    assert [(i["text"], i["done"], i["done_note"], [c["text"] for c in i["children"]]) for i in n["items"]] == [("Собрать цифры", False, None, ["Расходы"])]
    # в свой день — в «Моём дне», а до того — в «Запланированных»
    assert client.get("/api/day").json()["counts"]["all"] == 1
    go("2027-01-04")
    assert [i["id"] for i in client.get("/api/day").json()["items"]] == [n["id"]]


def test_done_undone_leaves_one(client, go):
    t = new(client, repeat={"every": "day"})
    post(client, f"/api/tasks/{t['id']}/complete")
    assert len(opened(client)) == 1
    back = post(client, f"/api/tasks/{t['id']}/reopen")  # кружок ещё раз: следующий раз ушёл, повтор на месте
    assert [x["id"] for x in opened(client)] == [t["id"]] and back["repeat"]["text"] == "каждый день"
    post(client, f"/api/tasks/{t['id']}/complete")
    assert undo_last(client, t["id"]).status_code == 200  # «Отменить» в сообщении
    assert [x["id"] for x in opened(client)] == [t["id"]]
    # следующий раз успели поправить: он остаётся с повтором, а возвращённая — разовая
    n = post(client, f"/api/tasks/{t['id']}/complete")["next"]
    client.patch(f"/api/tasks/{n['id']}", json={"estimate_min": 15})
    back = post(client, f"/api/tasks/{t['id']}/reopen")
    assert back["repeat"] is None and get(client, n["id"])["repeat"] and len(opened(client)) == 2


def test_done_before_its_day_and_back(client, go):
    t = new(client, day=MON + timedelta(days=7), repeat={"every": "week"})
    done = post(client, f"/api/tasks/{t['id']}/complete")
    assert done["day"] == str(MON) and done["next"]["day"] == "2027-01-11"
    assert post(client, f"/api/tasks/{t['id']}/reopen")["day"] == "2027-01-04"


def test_missed_is_one_task(client, go):
    t = new(client, repeat={"every": "week"})
    go("2026-12-29")  # не сделана в свой день — обычный перенос
    assert get(client, t["id"])["state"] == "carry"
    go("2027-01-04")
    x = get(client, t["id"])
    assert (x["state"], x["day"], x["missed"], x["carry_count"]) == ("planned", "2027-01-04", 1, 0)
    assert len(opened(client)) == 1 and client.get("/api/day").json()["carry"] == []
    go("2027-01-20")  # служба не работала: прошли 11-е и 18-е, последний раз ушёл в переносы
    x = get(client, t["id"])
    assert (x["state"], x["day"], x["missed"], x["carried_from"]) == ("carry", "2027-01-18", 3, "2027-01-18")
    n = post(client, f"/api/tasks/{t['id']}/complete")["next"]
    n = get(client, n["id"])
    assert (n["day"], n["missed"]) == ("2027-01-25", 0)


def test_daily_never_in_carry(client, go):
    t = new(client, repeat={"every": "day"})
    go("2026-12-29")
    x = get(client, t["id"])
    assert (x["state"], x["day"], x["missed"]) == ("planned", "2026-12-29", 1)
    assert client.get("/api/counts").json()["carry"] == 0


def test_moved_keeps_schedule(client, go):
    t = new(client, repeat={"every": "week"})
    post(client, f"/api/tasks/{t['id']}/plan", {"day": "2026-12-30"})
    go("2026-12-30")
    assert post(client, f"/api/tasks/{t['id']}/complete")["next"]["day"] == "2027-01-04"
    # отложили дальше следующего раза: он не считается пропущенным, пока не прошёл и новый день
    t = new(client, "Сверка", "2026-12-31", repeat={"every": "week"})
    post(client, f"/api/tasks/{t['id']}/plan", {"day": "2027-01-08"})
    go("2027-01-09")
    assert (get(client, t["id"])["state"], get(client, t["id"])["missed"]) == ("carry", 0)


def test_from_done_day(client, go):
    t = new(client, repeat={"every": "day", "n": 30, "base": "done"})
    go("2027-02-10")  # от дня выполнения пропусков нет — обычный перенос
    x = get(client, t["id"])
    assert (x["state"], x["missed"], x["repeat"]["next"]) == ("carry", 0, None)
    assert post(client, f"/api/tasks/{t['id']}/complete")["next"]["day"] == "2027-03-12"


def test_set_change_remove_skip(client, go):
    t = new(client, day=None)
    x = post(client, f"/api/tasks/{t['id']}/repeat", {"repeat": {"every": "week", "days": [4]}})
    assert (x["day"], x["state"]) == ("2026-12-31", "planned")  # без даты — на ближайший подходящий день
    x = post(client, f"/api/tasks/{t['id']}/skip")
    assert (x["day"], x["repeat"]["at"], x["missed"]) == ("2027-01-07", "2027-01-07", 0)
    assert undo_last(client, t["id"]).status_code == 200 and get(client, t["id"])["day"] == "2026-12-31"
    x = post(client, f"/api/tasks/{t['id']}/repeat", {"repeat": None})
    assert x["repeat"] is None
    assert post(client, f"/api/tasks/{t['id']}/complete")["next"] is None and opened(client) == []
    post(client, f"/api/tasks/{t['id']}/repeat", {"repeat": {"every": "day"}}, 400)
    # старая дата в переносах — не повод считать прошедшие недели пропусками
    old = new(client, "Старая")
    go("2027-01-13")
    post(client, f"/api/tasks/{old['id']}/repeat", {"repeat": {"every": "week"}})
    go("2027-01-18")
    assert get(client, old["id"])["missed"] == 1


@pytest.mark.parametrize("rule", [{"every": "hour"}, {"every": "day", "n": 0.5}, {"every": "day", "n": 100}, {"every": "week", "days": [8]},
                                  {"every": "week", "days": ["пн"]}, {"every": "day", "base": "x"}, "день", {"n": 2, "every": "day", "days": 5}])
def test_bad_rule_in_words(client, go, rule):
    for r in (client.post("/api/tasks", json={"title": "Отчёт", "day": None, "repeat": rule}),
              client.post("/api/tasks", json={"title": "Отчёт", "day": str(MON), "repeat": rule})):
        assert r.status_code == 400 and "овтор" in r.json()["error"], r.text
    assert opened(client) == []


def test_archive_and_delete_stop(client, go):
    for act in ("archive", "delete"):
        t = new(client, repeat={"every": "day"})
        client.delete(f"/api/tasks/{t['id']}") if act == "delete" else post(client, f"/api/tasks/{t['id']}/archive")
        go("2027-01-02")
        assert opened(client) == []
        go(MON)


def test_payment_task_has_its_own_repeat(client, go):
    from test_registries import payments

    payments(client, date_="2026-12-29")
    client.post("/api/dev/tick")
    (t,) = [x for x in client.get("/api/tasks").json() if "VPS" in x["title"]]
    r = client.post(f"/api/tasks/{t['id']}/repeat", json={"repeat": {"every": "month"}})
    assert r.status_code == 400 and "в самом платеже" in r.json()["error"]


# ---------- «Жду ответа» ----------

def test_wait_leaves_plan_and_returns(client, go):
    t = new(client, "Лимит", time="12:00")
    x = post(client, f"/api/tasks/{t['id']}/wait", {"until": "2026-12-31", "who": "  Иван,  провайдер "})
    assert (x["day"], x["time"], x["wait"]) == ("2026-12-31", None, {"since": "2026-12-28", "who": "Иван, провайдер"})
    assert client.get("/api/day").json()["items"] == [] and client.get("/api/counts").json()["answers"] == 1
    assert [i["id"] for i in client.get("/api/tasks", params={"answer": 1}).json()] == [t["id"]]
    go("2026-12-30")
    assert get(client, t["id"])["state"] == "planned" and client.get("/api/day").json()["carry"] == []
    go("2026-12-31")
    (i,) = client.get("/api/day").json()["items"]
    assert i["wait"]["who"] == "Иван, провайдер"
    assert "Лимит — ждали ответа: Иван, провайдер" in client.get("/api/digest/morning").json()["text"]
    # ждать ещё: счёт дней — с первого раза
    x = post(client, f"/api/tasks/{t['id']}/wait", {"until": "2027-01-03", "who": "Иван"})
    assert x["wait"]["since"] == "2026-12-28"
    x = post(client, f"/api/tasks/{t['id']}/answered")
    assert (x["day"], x["wait"]) == ("2026-12-31", None)
    post(client, f"/api/tasks/{t['id']}/answered", code=400)


def test_wait_refuses(client, go):
    t = new(client)
    for until in (None, str(MON), "2026-12-01"):
        post(client, f"/api/tasks/{t['id']}/wait", {"until": until}, 400)
    post(client, f"/api/tasks/{t['id']}/complete")
    post(client, f"/api/tasks/{t['id']}/wait", {"until": "2026-12-31"}, 400)


def test_wait_with_repeat(client, go):
    t = new(client, repeat={"every": "week"})
    post(client, f"/api/tasks/{t['id']}/wait", {"until": "2027-01-06"})
    go("2027-01-05")  # следующий раз прошёл, пока ждали: копии нет, пропуска нет
    assert len(opened(client)) == 1 and get(client, t["id"])["missed"] == 0
    n = post(client, f"/api/tasks/{t['id']}/complete")["next"]
    assert n["day"] == "2027-01-11" and get(client, n["id"])["wait"] is None


def test_digest_words(client, go):
    new(client, "Почта", repeat={"every": "day"})
    new(client, "Сверка")
    text = client.get("/api/digest/evening").json()["text"]
    assert "Не сделано, завтра снова: «Почта»." in text and "уйдёт в «Переносы»: «Сверка»." in text
    go("2026-12-29")
    assert "Почта — пропущено 1 раз" in client.get("/api/digest/morning").json()["text"]


def test_hermes(client, go):
    def call(c, tool, args):
        r = mcp_call(c, tool, **args)
        assert not r.get("isError"), r
        return r["_data"]

    assert client.patch("/api/settings", json={"hermes_bulk_limit": 20}).status_code == 200
    t = call(client, "create_task", {"title": "Отчёт", "day": str(MON), "repeat": {"every": "week", "days": [1]}})
    assert t["repeat"]["text"] == "каждый пн"
    assert call(client, "complete_task", {"task_id": t["id"]})["next"]["day"] == "2027-01-04"
    n = opened(client)[0]
    assert call(client, "skip_repeat", {"task_id": n["id"]})["day"] == "2027-01-11"
    assert call(client, "set_repeat", {"task_id": n["id"], "repeat": {"every": "none"}})["repeat"] is None
    assert call(client, "wait_answer", {"task_id": n["id"], "until": "2027-01-02", "who": "банк"})["wait"]["who"] == "банк"
    assert call(client, "answer_received", {"task_id": n["id"]})["day"] == str(MON)


def test_old_database_gets_columns(tmp_path):
    from sqlalchemy import text

    from taskhub.db import add_missing_columns, make_engine
    from taskhub.models import Base

    e = make_engine(str(tmp_path / "old.sqlite3"))
    Base.metadata.create_all(e)
    cols = ("repeat", "missed", "prev_id", "wait_since", "wait_for")
    with e.begin() as c:
        for x in cols:
            c.execute(text(f"ALTER TABLE task DROP COLUMN {x}"))
        c.execute(text("INSERT INTO task (title, kind, state, carry_count, sort, created_at) VALUES ('Была', 'task', 'backlog', 0, 0, '2026-12-01')"))
    assert sorted(add_missing_columns(e)) == sorted(f"task.{x}" for x in cols)
    from sqlalchemy.orm import Session

    with Session(e) as s:
        t = s.query(Task).one()
        assert (t.title, t.repeat, t.missed, t.wait_since) == ("Была", None, None, None)
