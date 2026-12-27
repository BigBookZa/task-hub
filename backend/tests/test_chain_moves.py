"""«Сдвиг цепочки» и «Шаблон из цепочки» (1.9.11)."""
from datetime import timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from taskhub import clock
from taskhub.models import Change, TaskType
from test_core import mk_template, mk_type

TZ = ZoneInfo("Asia/Yekaterinburg")


@pytest.fixture
def chain(client, today):
    """Партия с N = 20: прокси и аккаунты сегодня, прогрев завтра на 5 дней."""
    tpl = mk_template(client)
    return client.post(f"/api/templates/{tpl['id']}/run", json={"start": today.isoformat(), "name": "П-01", "n": 20}).json()


def d(today, n):
    return (today + timedelta(days=n)).isoformat()


def get(client, ch):
    return [(s["day"], s["until_day"]) for s in client.get(f"/api/chains/{ch['id']}").json()["steps"]]


def did(r):
    assert r.status_code == 200, r.text
    return r.headers["x-th-did"]


def test_shift_keeps_gaps_and_done_steps(client, today, chain):
    ids = [s["id"] for s in chain["steps"]]
    client.post(f"/api/tasks/{ids[0]}/complete", json={})
    before = get(client, chain)
    p = client.get(f"/api/chains/{chain['id']}/shift", params={"days": 2}).json()
    assert (p["from"], p["count"], p["error"], [s["moves"] for s in p["steps"]]) == (ids[1], 2, None, [False, True, True])
    assert get(client, chain) == before  # просмотр ничего не меняет
    g = did(client.post(f"/api/chains/{chain['id']}/shift", json={"days": 2}))
    assert get(client, chain) == [(d(today, 0), None), (d(today, 2), None), (d(today, 3), d(today, 7))]
    assert client.get("/api/journal").json()[0]["summary"] == "Сдвинул 2 шага цепочки «П-01» на 2 дня"
    assert client.post(f"/api/journal/{g}/undo", json={}).status_code == 200
    assert get(client, chain) == before


def test_shift_to_date_from_step_and_errors(client, today, chain):
    ids, url = [s["id"] for s in chain["steps"]], f"/api/chains/{chain['id']}/shift"
    did(client.post(url, json={"from": ids[2], "to": d(today, 4)}))
    assert get(client, chain) == [(d(today, 0), None), (d(today, 0), None), (d(today, 4), d(today, 8))]
    r = client.post(url, json={"days": -1})
    assert r.status_code == 400 and "попал бы в прошлое" in r.json()["error"]
    assert client.post(url, json={"days": 0}).status_code == 400
    assert client.post(url, json={"from": 999, "days": 1}).status_code == 400
    did(client.post(url, json={"from": ids[2], "days": -3}))
    assert get(client, chain)[2] == (d(today, 1), d(today, 5))


def test_late_chain_and_running_step(client, today, chain):
    """Просроченные шаги не остаются в прошлом. Предыдущие сделаны, шаг уже идёт — он продлевается, начало на месте."""
    url = f"/api/chains/{chain['id']}/shift"
    clock.set_today(TZ, today + timedelta(days=3))
    client.post("/api/dev/today", json={"day": d(today, 3)})
    p = client.get(url, params={"days": 1}).json()
    assert p["min_days"] == 3 and "сдвиньте на 3 дня или больше" in p["error"]
    did(client.post(url, json={"days": 3}))
    steps = client.get(f"/api/chains/{chain['id']}").json()["steps"]
    assert [(s["day"], s["until_day"], s["state"]) for s in steps] == [
        (d(today, 3), None, "planned"), (d(today, 3), None, "planned"), (d(today, 4), d(today, 8), "planned")]
    for s in steps[:2]:
        client.post(f"/api/tasks/{s['id']}/complete", json={})
    client.post("/api/dev/today", json={"day": d(today, 5)})
    did(client.post(url, json={"days": 2}))
    assert get(client, chain)[2] == (d(today, 4), d(today, 10))


def test_waiting_step_is_not_running(client, today, chain):
    """Дни многодневного шага наступили, но предыдущие не сделаны: он ещё не начат и переезжает целиком, не раньше их."""
    client.post("/api/dev/today", json={"day": d(today, 2)})
    url = f"/api/chains/{chain['id']}/shift"
    p = client.get(url, params={"days": 1}).json()
    assert p["min_days"] == 2 and "сдвиньте на 2 дня или больше" in p["error"]
    did(client.post(url, json={"days": 2}))
    assert get(client, chain) == [(d(today, 2), None), (d(today, 2), None), (d(today, 3), d(today, 7))]


def test_rest_after_one_step_and_one_undo(client, today, chain):
    ids = [s["id"] for s in chain["steps"]]
    before = get(client, chain)
    r = client.post(f"/api/tasks/{ids[0]}/plan", json={"day": d(today, 2)})
    assert r.json()["rest"] == {"chain_id": chain["id"], "chain": "П-01", "days": 2, "count": 2}
    g = did(r)
    s = client.post(f"/api/chains/{chain['id']}/shift", json={"after": ids[0], "days": 2, "join": g})
    assert did(s) == g
    assert get(client, chain) == [(d(today, 2), None), (d(today, 2), None), (d(today, 3), d(today, 7))]
    top = client.get("/api/journal").json()[0]
    assert (top["group_id"], top["summary"], top["count"]) == (g, "Сдвинул 3 шага цепочки «П-01» на 2 дня", 3)
    assert client.post(f"/api/journal/{g}/undo", json={}).status_code == 200
    assert get(client, chain) == before
    # откаченное действие не продолжить: сдвиг пишется отдельно
    s = client.post(f"/api/chains/{chain['id']}/shift", json={"after": ids[0], "days": 1, "join": g})
    assert did(s) != g


def test_rest_is_not_offered(client, today, chain):
    ids = [s["id"] for s in chain["steps"]]
    assert client.post(f"/api/tasks/{ids[2]}/plan", json={"day": d(today, 4)}).json()["rest"] is None  # последний
    assert client.post(f"/api/tasks/{ids[0]}/plan", json={"day": d(today, 0)}).json()["rest"] is None  # тот же день
    one = client.post("/api/tasks", json={"title": "Сама по себе", "day": today.isoformat()}).json()["id"]
    assert client.post(f"/api/tasks/{one}/plan", json={"day": d(today, 1)}).json()["rest"] is None


def test_milestone_warning(client, today, chain):
    goal = client.post("/api/goals", json={"name": "Аккаунты", "kind": "result", "deadline": d(today, 60)})
    assert goal.status_code == 200, goal.text
    gid = goal.json()["id"]
    m = client.post(f"/api/goals/{gid}/milestones", json={"name": "100 аккаунтов", "day": d(today, 6), "links": [{"type": "chain", "id": chain["id"]}]})
    assert m.status_code == 200, m.text
    url = f"/api/chains/{chain['id']}/shift"
    assert client.get(url, params={"days": 1}).json()["late"] == []
    (late,) = client.get(url, params={"days": 2}).json()["late"]
    assert (late["name"], late["day"], late["over"]) == ("100 аккаунтов", d(today, 6), 1)


def test_template_same_types_and_number(client, today, chain):
    """Цепочка как есть: типы те же, дни те же, вместо 20 — {N}."""
    dr = client.get(f"/api/chains/{chain['id']}/template").json()
    assert (dr["prefer"], dr["n"], dr["plan_days"], [s["new_type"] for s in dr["steps"]]) == ("plan", {"value": "20", "sure": True}, 6, [False] * 3)
    assert [s["title_n"] for s in dr["steps"]] == ["Проверить прокси", "Подготовить {N} аккаунтов", "Прогрев {N}"]
    n = len(client.get("/api/types").json())
    t = client.post(f"/api/chains/{chain['id']}/template", json={"name": "Партия 2", "days": "plan", "n": True}).json()
    assert [(s["title"], s["day_offset"], s["duration_days"], s["short"], s["link_hard"]) for s in t["steps"]] == [
        ("Проверить прокси", 0, 1, "Прокси", True), ("Подготовить {N} аккаунтов", 0, 1, "Аккаунты", False), ("Прогрев {N}", 1, 5, "Прогрев", True)]
    assert len(client.get("/api/types").json()) == n
    again = client.post(f"/api/templates/{t['id']}/run", json={"start": today.isoformat(), "name": "П-02", "n": 30}).json()
    assert [s["title"] for s in again["steps"]] == ["Проверить прокси", "Подготовить 30 аккаунтов", "Прогрев 30"]


def test_template_facts_and_own_type(client, db, today, chain):
    ids = [s["id"] for s in chain["steps"]]
    client.post(f"/api/tasks/{ids[1]}/items", json={"text": "Сверить 20 почт", "estimate_min": 15})
    old = {t["id"]: t["checklist"] for t in client.get("/api/types").json()}
    for k, day in ((0, 1), (1, 3), (2, 9)):
        client.post("/api/dev/today", json={"day": d(today, day)})
        assert client.post(f"/api/tasks/{ids[k]}/complete", json={"force": True}).status_code == 200
    dr = client.get(f"/api/chains/{chain['id']}/template").json()
    # вышло: прокси 1–2-й день; аккаунты ждали их и шли со 2-го по 4-й; прогрев ждать не обязан — с 2-го по 10-й
    assert (dr["prefer"], dr["fact_days"], dr["plan_days"]) == ("fact", 10, 6)
    assert [(s["fact"]["day_offset"], s["fact"]["duration_days"]) for s in dr["steps"]] == [(0, 2), (1, 3), (1, 9)]
    assert [s["new_type"] for s in dr["steps"]] == [False, True, False]
    r = client.post(f"/api/chains/{chain['id']}/template", json={"name": "Быстрая", "days": "fact", "n": True})
    g, t = did(r), r.json()
    tt = db.get(TaskType, t["steps"][1]["type_id"])
    assert tt.name == "Подготовка — Быстрая" and [x["text"] for x in tt.checklist] == ["Завести {N} почт", "Профили", "Сверить {N} почт"]
    assert tt.hint == "Шаг 1\nШаг 2"
    now = {x["id"]: x["checklist"] for x in client.get("/api/types").json()}
    assert all(now[i] == old[i] for i in old)
    # одно «Отменить» убирает и шаблон, и новый тип
    assert client.post(f"/api/journal/{g}/undo", json={}).status_code == 200
    assert {x["id"] for x in client.get("/api/types").json()} == set(old)
    assert all(x["name"] != "Быстрая" for x in client.get("/api/templates").json())


def test_template_plan_ignores_later_moves(client, today, chain):
    did(client.post(f"/api/chains/{chain['id']}/shift", json={"from": chain["steps"][2]["id"], "days": 5}))
    dr = client.get(f"/api/chains/{chain['id']}/template").json()
    assert dr["steps"][2]["plan"] == {"day_offset": 1, "duration_days": 5} and dr["steps"][2]["fact"] == {"day_offset": 6, "duration_days": 5}


def test_template_from_hand_made_chain(client, today):
    """Цепочка из своих задач: без типа — тип заводится по чек-листу, число из двух названий предлагается, но не само."""
    a = client.post("/api/tasks", json={"title": "Купить 15 симок", "day": today.isoformat()}).json()["id"]
    b = client.post("/api/tasks", json={"title": "Оформить 15 аккаунтов", "day": d(today, 2), "estimate_min": 90}).json()["id"]
    e = client.post("/api/tasks", json={"title": "Проверить за 5 минут"}).json()["id"]
    client.post(f"/api/tasks/{b}/items", json={"text": "Взять симку"})
    ch = client.post("/api/chains", json={"name": "Симки", "task_ids": [a, b, e]}).json()
    dr = client.get(f"/api/chains/{ch['id']}/template").json()
    assert dr["n"] == {"value": "15", "sure": False} and dr["steps"][2]["plan"] == {"day_offset": 2, "duration_days": 1}
    t = client.post(f"/api/chains/{ch['id']}/template", json={"name": "Симки", "titles": ["Купить {N} симок", "Оформить {N} аккаунтов", "Проверить"], "n": True}).json()
    assert [(s["title"], s["type"], s["day_offset"], s["estimate_min"]) for s in t["steps"]] == [
        ("Купить {N} симок", None, 0, None), ("Оформить {N} аккаунтов", "Оформить N аккаунтов", 2, 90), ("Проверить", None, 2, None)]
    assert client.post(f"/api/chains/{ch['id']}/template", json={"name": "x", "titles": ["одно"]}).status_code == 400
    assert client.post(f"/api/chains/{ch['id']}/template", json={"name": "x", "days": "когда-нибудь"}).status_code == 400


def test_mk_type_untouched(client):
    assert mk_type(client)["hint_version"] == 1
