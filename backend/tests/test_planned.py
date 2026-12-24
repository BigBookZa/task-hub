"""«Запланированные» и другие дни в «Моём дне» (1.8.1): календарь за диапазон, платежи по дням, «Впереди»,
план другого дня без «Сейчас», цели и переносов, прошлые дни — только просмотр."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from test_mcp import call
from test_registries import add, payments

from taskhub import registries as R
from taskhub.models import Task

TODAY = date(2026, 12, 24)  # четверг


@pytest.fixture
def day0(client) -> date:
    assert client.post("/api/dev/today", json={"day": TODAY.isoformat()}).status_code == 200
    return TODAY


def iso(d: date) -> str:
    return d.isoformat()


def task(client, title, d: date | None, **kw) -> dict:
    r = client.post("/api/tasks", json={"title": title, "day": iso(d) if d else None, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def cal(client, a: date, b: date) -> dict:
    r = client.get("/api/calendar", params={"start": iso(a), "end": iso(b)})
    assert r.status_code == 200, r.text
    return r.json()


def titles(c: dict, d: date) -> list[str]:
    return [t["title"] for t in c["days"].get(iso(d), {}).get("items", [])]


def test_tasks_by_day_in_range(client, day0):
    task(client, "Сегодня утром", day0, part="morning")
    task(client, "Вторник", day0 + timedelta(days=5), part="day", time="14:00")
    task(client, "Вторник утро", day0 + timedelta(days=5), part="morning")
    task(client, "За пределами", day0 + timedelta(days=40))
    c = cal(client, date(2026, 11, 30), date(2027, 1, 3))
    assert c["today"] == iso(day0) and c["start"] == "2026-11-30" and c["end"] == "2027-01-03"
    assert titles(c, day0) == ["Сегодня утром"]
    # внутри дня — по частям дня и времени, как в «Моём дне»
    assert titles(c, day0 + timedelta(days=5)) == ["Вторник утро", "Вторник"]
    assert all("За пределами" not in titles(c, date(2026, 11, 30) + timedelta(days=i)) for i in range(35))
    # пустые дни в ответ не попадают
    assert iso(day0 + timedelta(days=1)) not in c["days"]


def test_multi_day_task_in_each_day(client, day0):
    t = task(client, "Три дня", day0 + timedelta(days=2), until_day=iso(day0 + timedelta(days=4)))
    c = cal(client, day0, day0 + timedelta(days=10))
    for i in (2, 3, 4):
        assert titles(c, day0 + timedelta(days=i)) == ["Три дня"]
    assert iso(day0 + timedelta(days=5)) not in c["days"]
    # начало раньше диапазона — задача всё равно видна в днях диапазона
    c2 = cal(client, day0 + timedelta(days=3), day0 + timedelta(days=3))
    assert [x["id"] for x in c2["days"][iso(day0 + timedelta(days=3))]["items"]] == [t["id"]]


def test_done_shown_backlog_carry_ideas_not(client, day0):
    d = task(client, "Сделано", day0)
    client.post(f"/api/tasks/{d['id']}/complete", json={})
    task(client, "Беклог", None)
    client.post("/api/tasks", json={"title": "Идея", "kind": "idea"})
    task(client, "Уйдёт в переносы", day0)
    client.post("/api/dev/today", json={"day": iso(day0 + timedelta(days=1))})  # вчерашняя незакрытая → «Переносы»
    c = cal(client, day0 - timedelta(days=3), day0 + timedelta(days=3))
    items = c["days"][iso(day0)]["items"]
    assert [(x["title"], x["state"]) for x in items] == [("Сделано", "done")]
    every = [x["title"] for v in c["days"].values() for x in v["items"]]
    assert "Беклог" not in every and "Идея" not in every and "Уйдёт в переносы" not in every


def test_range_limits(client, day0):
    assert client.get("/api/calendar", params={"start": "2026-12-10", "end": "2026-12-01"}).status_code == 400
    r = client.get("/api/calendar", params={"start": "2026-01-01", "end": "2026-12-31"})
    assert r.status_code == 400 and "62" in r.json()["error"]
    assert client.get("/api/calendar", params={"start": "2026-12-01"}).status_code == 422


def test_payment_upcoming_with_task_day_and_repeats(client, day0):
    reg, rec = payments(client, remind=3, repeat="month", date_=iso(day0 + timedelta(days=5)), amount=890, name="Домен")
    c = cal(client, day0, day0 + timedelta(days=60))
    p = c["days"][iso(day0 + timedelta(days=5))]["pay"]
    assert len(p) == 1 and p[0]["title"] == "Домен" and p[0]["amount"] == "890\u00a0₽"
    assert p[0]["paid"] is False and p[0]["late"] is False and p[0]["registry_id"] == reg["id"]
    # «Оплатить» встанет за 3 дня до платежа
    assert p[0]["task_day"] == iso(day0 + timedelta(days=2)) and p[0]["task_set"] is False
    # повтор раз в месяц — следующий платёж тоже в календаре
    nxt = R.add_months(day0 + timedelta(days=5), 1)
    assert c["days"][iso(nxt)]["pay"][0]["title"] == "Домен"
    assert c["days"][iso(nxt)]["pay"][0]["task_set"] is False


def test_payment_from_any_pay_registry_and_without_task(client, day0):
    reg = client.post("/api/registries", json={"name": "Подписки", "fields": [
        {"name": "Что", "kind": "text"}, {"name": "Когда", "kind": "reminder"}]}).json()
    add(client, reg["id"], **{"Что": "SMS-шлюз", "Когда": {"date": iso(day0 + timedelta(days=1)), "repeat": "none",
                                                           "task": False}})
    c = cal(client, day0, day0 + timedelta(days=40))
    p = c["days"][iso(day0 + timedelta(days=1))]["pay"]
    assert p[0]["title"] == "SMS-шлюз" and p[0]["amount"] == "" and p[0]["task_day"] is None
    # без повтора — одна дата
    assert sum(len(v["pay"]) for v in c["days"].values()) == 1


def test_paid_payment_shown_as_paid_on_its_date(client, day0, db):
    reg, rec = payments(client, remind=3, repeat="month", date_=iso(day0 - timedelta(days=2)), amount=1290)
    c = cal(client, day0 - timedelta(days=5), day0)
    late = c["days"][iso(day0 - timedelta(days=2))]["pay"]
    assert late[0]["late"] is True and late[0]["paid"] is False
    assert client.post(f"/api/records/{rec['id']}/paid").status_code == 200
    c = cal(client, day0 - timedelta(days=5), day0 + timedelta(days=40))
    was = c["days"][iso(day0 - timedelta(days=2))]["pay"]
    assert len(was) == 1 and was[0]["paid"] is True and was[0]["amount"] == "1\u00a0290\u00a0₽"
    # следующий платёж — через месяц, ждёт оплаты
    nxt = R.add_months(day0 - timedelta(days=2), 1)
    assert c["days"][iso(nxt)]["pay"][0]["paid"] is False
    # «Откатить» «Оплачено» — снова не оплачен
    g = client.get("/api/journal").json()[0]
    assert client.post(f"/api/journal/{g['group_id']}/undo", json={}).status_code == 200
    c = cal(client, day0 - timedelta(days=5), day0)
    assert c["days"][iso(day0 - timedelta(days=2))]["pay"][0]["paid"] is False


def test_pay_task_already_set(client, day0, db):
    _, rec = payments(client, remind=3, date_=iso(day0 + timedelta(days=2)))
    R.tick(db)
    db.commit()
    p = cal(client, day0, day0 + timedelta(days=3))["days"][iso(day0 + timedelta(days=2))]["pay"][0]
    assert p["task_set"] is True and p["task_day"] == iso(day0)
    t = db.query(Task).filter(Task.title.like("Оплатить%")).one()
    assert t.day == day0


def test_ahead_and_nav_count(client, day0):
    # чт 24.12: завтра пт 25, до конца недели — по вс 27, до конца декабря — по 31
    task(client, "Сегодня", day0)
    task(client, "Завтра", day0 + timedelta(days=1))
    task(client, "Суббота", day0 + timedelta(days=2))
    task(client, "Вторник", day0 + timedelta(days=5))
    task(client, "Январь", date(2027, 1, 12))
    done = task(client, "Сделано заранее", day0 + timedelta(days=3))
    client.post(f"/api/tasks/{done['id']}/complete", json={})
    payments(client, date_=iso(day0 + timedelta(days=5)), amount=890, name="Домен")
    a = cal(client, day0, day0)["ahead"]
    assert (a["tomorrow"], a["week"], a["month"], a["total"]) == (1, 2, 3, 4)
    assert a["week_end"] == "2026-12-27" and a["month_end"] == "2026-12-31"
    assert a["pay"]["date"] == iso(day0 + timedelta(days=5)) and a["pay"]["title"] == "Домен"
    assert client.get("/api/counts").json()["planned_ahead"] == 4


def test_other_day_plan_without_now_goal_carry(client, day0):
    task(client, "Вчерашняя", day0)
    client.post("/api/dev/today", json={"day": iso(day0 + timedelta(days=1))})
    today = day0 + timedelta(days=1)
    task(client, "Сегодня", today)
    task(client, "Через день", today + timedelta(days=2))
    g = client.post("/api/goals", json={"name": "Цель", "kind": "level", "target": 5, "deadline": iso(today + timedelta(days=30))})
    assert g.status_code == 200, g.text
    cur = client.get("/api/day").json()
    assert cur["now_id"] is not None and len(cur["carry"]) == 1
    other = client.get("/api/day", params={"d": iso(today + timedelta(days=2))}).json()
    assert other["day"] == iso(today + timedelta(days=2)) and other["today"] == iso(today)
    assert [t["title"] for t in other["items"]] == ["Через день"]
    assert other["now_id"] is None and other["carry"] == [] and other["goal"] is None and other["goal_proposals"] == []
    past = client.get("/api/day", params={"d": iso(day0 - timedelta(days=1))}).json()
    assert past["carry"] == [] and past["now_id"] is None


def test_past_days_read_only(client, day0):
    r = client.post("/api/tasks", json={"title": "Вчера", "day": iso(day0 - timedelta(days=1))})
    assert r.status_code == 400 and "только просмотр" in r.json()["error"]
    t = task(client, "Сегодня", day0)
    r = client.post(f"/api/tasks/{t['id']}/plan", json={"day": iso(day0 - timedelta(days=1))})
    assert r.status_code == 400 and "только просмотр" in r.json()["error"]
    r = client.patch(f"/api/tasks/{t['id']}", json={"day": iso(day0 - timedelta(days=2))})
    assert r.status_code == 400
    # на будущий день — можно, срок многодневной задачи переносится вместе с ней
    t2 = task(client, "Два дня", day0, until_day=iso(day0 + timedelta(days=1)))
    moved = client.post(f"/api/tasks/{t2['id']}/plan", json={"day": iso(day0 + timedelta(days=5))}).json()
    assert moved["day"] == iso(day0 + timedelta(days=5)) and moved["until_day"] == iso(day0 + timedelta(days=6))
    # Гермес через MCP — то же правило
    res = call(client, "create_task", title="Гермес в прошлое", day=iso(day0 - timedelta(days=3)))
    assert res.get("isError") and "только просмотр" in res["content"][0]["text"]
    res = call(client, "plan_task", task_id=t["id"], day=iso(day0 - timedelta(days=3)))
    assert res.get("isError") and "только просмотр" in res["content"][0]["text"]
    assert client.get(f"/api/tasks/{t['id']}").json()["day"] == iso(day0)


def test_drag_move_and_undo(client, day0):
    t = task(client, "Перетащить", day0 + timedelta(days=5), part="morning", time="09:00")
    r = client.post(f"/api/tasks/{t['id']}/plan", json={"day": iso(day0 + timedelta(days=6))})
    assert r.status_code == 200
    c = cal(client, day0, day0 + timedelta(days=10))
    assert titles(c, day0 + timedelta(days=6)) == ["Перетащить"] and iso(day0 + timedelta(days=5)) not in c["days"]
    moved = c["days"][iso(day0 + timedelta(days=6))]["items"][0]
    assert moved["part"] == "morning" and moved["time"] == "09:00"
    g = client.get("/api/journal").json()[0]
    assert client.post(f"/api/journal/{g['group_id']}/undo", json={}).status_code == 200
    assert titles(cal(client, day0, day0 + timedelta(days=10)), day0 + timedelta(days=5)) == ["Перетащить"]
