"""«Часы в дне» (1.9.10): сумма по частям дня, предупреждение и подсказка."""
from datetime import date, timedelta
from zoneinfo import ZoneInfo

import pytest

from taskhub import clock
from taskhub import hours as H
from taskhub import services as S

TZ = ZoneInfo("Asia/Yekaterinburg")
PARTS = {"morning": ["05:20", "07:10"], "day": ["11:00", "18:00"], "evening": ["21:00", "23:00"]}


@pytest.fixture
def day(client, today):
    """Понятные часы (как у пользователя) и время 11:00."""
    client.patch("/api/settings", json={"parts": PARTS})
    at = lambda t: clock.set_today(TZ, today, t)  # noqa: E731
    at("11:00")
    return at


def add(client, title, day, **kw):
    r = client.post("/api/tasks", json={"title": title, "day": day.isoformat(), **kw})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def plan(client, d=None):
    return client.get("/api/day" + (f"?d={d.isoformat()}" if d else "")).json()


def test_sums_by_part(client, today, day):
    tm = today + timedelta(days=1)
    add(client, "А", tm, part="day", estimate_min=180)
    add(client, "Б", tm, part="day", estimate_min=150)
    add(client, "В", tm, part="day")
    add(client, "Г", tm, estimate_min=20)
    h = plan(client, tm)["hours"]
    assert h["parts"]["day"] == {"avail": 420, "planned": 330, "unrated": 1}
    assert h["parts"]["morning"] == {"avail": 110, "planned": 0, "unrated": 0}
    assert h["none"] == {"planned": 20, "unrated": 0}
    assert (h["avail"], h["planned"], h["unrated"], h["hint"]) == (650, 350, 1, None)


def test_hint_picks_shortest_enough_and_free_part(client, today, day):
    tm = today + timedelta(days=1)
    add(client, "Долгая", tm, part="day", estimate_min=180, time="12:00")
    add(client, "Со временем", tm, part="day", estimate_min=60, time="14:00")
    add(client, "Полтора", tm, part="day", estimate_min=90)
    fit = add(client, "Час", tm, part="day", estimate_min=60)
    add(client, "Два с половиной", tm, part="day", estimate_min=90)
    h = plan(client, tm)["hours"]["hint"]
    assert (h["part"], h["over"], h["cut"], h["to"]) == ("day", 60, False, "evening")
    assert h["task"] == {"id": fit, "title": "Час", "mins": 60}
    assert H.text(h) == "Днём не поместится 1 ч"
    # вечером места уже нет — остаётся только следующий день
    add(client, "Вечер", tm, part="evening", estimate_min=90)
    h = plan(client, tm)["hours"]["hint"]
    assert h["to"] is None and h["next_day"] == (tm + timedelta(days=1)).isoformat()


def test_today_counts_from_now(client, today, day):
    add(client, "Сейчас", today, part="day", estimate_min=120)
    b = add(client, "Потом", today, part="day", estimate_min=60)
    assert plan(client)["hours"]["hint"] is None
    day("16:00")
    p = plan(client)
    h = p["hours"]["hint"]
    assert (h["over"], h["cut"], h["left_avail"], h["until"]) == (60, True, 120, "18:00")
    assert h["task"]["id"] == b and h["to"] == "evening" and p["hours"]["parts"]["day"]["planned"] == 180
    assert H.text(h) == "Днём не поместится 1 ч: до 18:00 осталось 2 ч"
    # день кончился: его дела помещаются в вечер — молчим, не помещаются — говорим про весь остаток
    day("19:00")
    h = plan(client)["hours"]["hint"]
    assert (h["part"], h["over"], h["until"]) == (None, 60, "23:00")
    client.post(f"/api/tasks/{b}/complete")
    assert plan(client)["hours"]["hint"] is None
    day("23:30")
    h = plan(client)["hours"]["hint"]
    assert H.text(h) == "Сегодня не поместится 2 ч: время на сегодня вышло"


def test_done_and_checklist_reduce_left(client, today, day):
    a = add(client, "Аккаунты", today, part="day", estimate_min=400)
    for k in range(4):
        client.post(f"/api/tasks/{a}/items", json={"text": f"п{k}"})
    add(client, "Ещё", today, part="day", estimate_min=100)
    assert plan(client)["hours"]["hint"]["over"] == 80
    it = client.get(f"/api/tasks/{a}").json()["items"][0]["id"]
    client.post(f"/api/items/{it}/check", json={"done": True})
    p = plan(client)
    assert p["hours"]["hint"] is None and p["hours"]["parts"]["day"]["planned"] == 500
    # у пунктов свои оценки — они важнее оценки задачи
    client.patch(f"/api/items/{it}", json={"estimate_min": 30})
    assert next(i for i in plan(client)["items"] if i["id"] == a)["mins"] == 30


def test_many_days_split(client, today, day):
    tm = today + timedelta(days=1)
    a = add(client, "Прогрев", tm, part="morning", estimate_min=100, until_day=(tm + timedelta(days=4)).isoformat())
    for k in range(5):
        p = plan(client, tm + timedelta(days=k))
        assert (p["items"][0]["id"], p["items"][0]["mins"], p["hours"]["parts"]["morning"]["planned"]) == (a, 20, 20)


def test_template_estimate_per_day(client, today, day):
    ty = client.post("/api/types", json={"name": "Прогрев", "default_title": "Прогрев", "estimate_min": 20}).json()["id"]
    tpl = client.post("/api/templates", json={"name": "П", "steps": [{"type_id": ty, "duration_days": 5}, {"type_id": ty, "day_offset": 5}]}).json()["id"]
    tm = today + timedelta(days=1)
    ch = client.post(f"/api/templates/{tpl}/run", json={"start": tm.isoformat(), "name": "П-1"}).json()
    ids = [s["id"] for s in ch["steps"]]
    assert [client.get(f"/api/tasks/{i}").json()["estimate_min"] for i in ids] == [100, 20]
    assert plan(client, tm)["items"][0]["mins"] == 20


def test_payment_is_not_offered(client, db, today, day):
    from taskhub import registries as R
    from test_registries import payments

    payments(client, date_=today.isoformat())
    client.post("/api/dev/tick")
    pay = next(i for i in plan(client)["items"] if "VPS" in i["title"])
    client.patch(f"/api/tasks/{pay['id']}", json={"part": "evening", "estimate_min": 300})
    add(client, "Первая", today, part="day", estimate_min=10)
    h = plan(client)["hours"]["hint"]
    assert h["part"] == "evening" and h["task"] is None and R.payment_of(db, pay["id"]) is not None


def test_past_day_has_no_hint_and_midnight(client, db, today, day):
    client.patch("/api/settings", json={"parts": {**PARTS, "evening": ["21:00", "00:00"]}})
    assert plan(client)["hours"]["parts"]["evening"]["avail"] == 180
    assert plan(client, today - timedelta(days=1))["hours"]["hint"] is None
    assert H.words(5) == "5 мин" and H.words(60) == "1 ч" and H.words(95) == "1 ч 35 мин"


def test_digest_line(client, db, today, day):
    from taskhub import digest

    day("05:30")
    add(client, "Первая", today, part="day", estimate_min=400)
    assert "не поместится" not in digest.compose(db, "morning")["text"]
    add(client, "Справка", today, part="day", estimate_min=60)
    db.expire_all()
    assert "Днём не поместится 40 мин. Можно сдвинуть «Справка» (1 ч)." in digest.compose(db, "morning")["text"].split("\n")
    assert isinstance(S.today(db), date)
