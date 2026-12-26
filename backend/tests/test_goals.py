"""Цели (этап 4): три вида, значение вручную и по реестру, вехи, сигналы, дайджест, полоса дня, MCP, задание Hermes."""
from datetime import date, timedelta

import pytest
from sqlalchemy import create_engine, inspect, text

from taskhub import registries as R
from taskhub import services as S
from test_mcp import call

TODAY = date(2026, 12, 21)


@pytest.fixture
def day(client):
    """Сегодня — 21.12.2026 (часы режима разработки)."""
    r = client.post("/api/dev/today", json={"day": TODAY.isoformat()})
    assert r.status_code == 200, r.text
    return TODAY


def iso(d: date) -> str:
    return d.isoformat()


def goal(client, **body):
    r = client.post("/api/goals", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def value(client, gid, v, **kw):
    r = client.post(f"/api/goals/{gid}/value", json={"value": v, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def last_group(client):
    return client.get("/api/journal").json()[0]["group_id"]


# ---------------- накопить к сроку ----------------

def test_accum_lag_days_and_undo(client, day):
    g = goal(client, name="Машина за 5 млн", kind="accum", target=5_000_000, unit="₽",
             since=iso(day - timedelta(days=100)), deadline=iso(day + timedelta(days=100)))
    assert g["is_main"] is True  # первая цель — главная сама
    assert g["signal"]["level"] == "red" and g["signal"]["text"] == "отстаём на 100 дней"
    assert g["label"] == "накоплено" and g["of_text"] == "из 5\u00a0000\u00a0000\u00a0₽"
    g = value(client, g["id"], 2_400_000)
    assert g["signal"]["level"] == "behind" and g["signal"]["text"] == "отстаём на 4 дня", g["signal"]
    assert "чтобы успеть, нужно ещё 2\u00a0600\u00a0000\u00a0₽ за 100 дней" == g["need_text"]
    g = value(client, g["id"], 200_000, add=True)  # «пришло ещё 200 тысяч»
    assert g["value"] == 2_600_000 and g["signal"]["level"] == "ok"
    gid = last_group(client)
    assert client.post(f"/api/journal/{gid}/undo", json={}).status_code == 200
    g = client.get(f"/api/goals/{g['id']}").json()
    assert g["value"] == 2_400_000 and g["signal"]["text"] == "отстаём на 4 дня"


def test_accum_decrease_from_start_and_reached(client, day, db):
    g = goal(client, name="Долг 300 тыс.", kind="accum", target=0, unit="₽", direction="le", start_value=300_000,
             since=iso(day - timedelta(days=50)), deadline=iso(day + timedelta(days=50)))
    assert g["signal"]["text"] == "отстаём на 50 дней"
    g = value(client, g["id"], 150_000)
    assert g["signal"]["level"] == "ok"
    g = value(client, g["id"], 200_000)
    assert g["signal"]["text"] == "отстаём на 17 дней"
    g = value(client, g["id"], 0)
    assert g["signal"]["level"] == "done"
    from taskhub import goals as G

    assert G.tick(db)["reached"] == 1
    db.commit()
    lst = client.get("/api/goals").json()
    assert lst["goals"] == [] and lst["archive"][0]["state"] == "reached" and lst["main_id"] is None
    text_ = client.get("/api/digest/morning").json()["text"]
    assert "Поздравляю: цель «Долг 300 тыс.» достигнута" in text_


def test_deadline_passed(client, day):
    g = goal(client, name="Подушка", kind="accum", target=600_000, unit="₽", since=iso(day - timedelta(days=30)),
             deadline=iso(day - timedelta(days=1)))
    g = value(client, g["id"], 100_000)
    assert g["signal"]["level"] == "red" and g["signal"]["text"] == "срок прошёл" and g["color"] == "red"


# ---------------- держать темп по реестру ----------------

def _posts(db, monthly: dict[tuple[int, int], int]):
    r = S_reg(db, "Посты", [{"name": "Название", "kind": "text"},
                            {"name": "Статус", "kind": "status", "opts": {"values": [{"v": "черновик", "c": "gray"},
                                                                                       {"v": "опубликован", "c": "teal"}]}},
                            {"name": "Дата публикации", "kind": "date"}])
    fields = R.fields_of(db, r.id)
    st = next(f for f in fields if f.name == "Статус")
    R.create_view(db, S.ME, r.id, "Опубликованы", [{"field_id": st.id, "op": "eq", "value": "опубликован"}])
    n = 0
    for (y, m), k in monthly.items():
        for i in range(k):
            n += 1
            R.create_record(db, S.ME, r.id, {"Название": f"Пост {n}", "Статус": "опубликован",
                                             "Дата публикации": date(y, m, 1 + i % 18).isoformat()})
    R.create_record(db, S.ME, r.id, {"Название": "Черновик", "Статус": "черновик", "Дата публикации": "2026-12-02"})
    db.commit()
    return r


def S_reg(db, name, fields):
    return R.create_registry(db, S.ME, name, fields)


def test_rate_by_registry_bars_streak_and_digest(client, day, db):
    _posts(db, {(2026, 7): 12, (2026, 8): 19, (2026, 9): 24, (2026, 10): 31, (2026, 11): 33, (2026, 12): 18})
    g = goal(client, name="Посты в Telegram", kind="rate", target=30, unit="постов", period="month", since="2026-10-01",
             source={"type": "reg", "registry": "Посты", "view": "Опубликованы"})
    assert g["source"]["date_field_id"], "единственное поле-дата выбирается само"
    assert [b["value"] for b in g["bars"]] == [12, 19, 24, 31, 33, 18]
    assert [b["label"] for b in g["bars"]] == ["июл", "авг", "сен", "окт", "ноя", "дек"]
    assert [b["before"] for b in g["bars"]] == [True, True, True, False, False, False]
    assert g["done_k"] == 2 and g["done_m"] == 2 and g["streak"] == 2
    assert g["plan"] == 20 and g["signal"]["text"] == "отстаём на 2\u00a0поста" and g["signal"]["short"] == "−2"
    assert g["label"] == "за декабрь" and g["of_text"] == "из 30\u00a0постов"
    assert "«Посты в Telegram»: 18 из 30\u00a0постов за декабрь, отстаём на 2\u00a0поста." in g["digest"]
    assert "по реестру «Посты»" in g["source_text"].lower() or "По реестру «Посты»" in g["source_text"]
    # значение по реестру вручную не вносится
    r = client.post(f"/api/goals/{g['id']}/value", json={"value": 5})
    assert r.status_code == 400 and "считается по реестру" in r.json()["error"]


def test_rate_manual_per_period_and_limit(client, day):
    g = goal(client, name="Посты вручную", kind="rate", target=30, unit="постов", period="month")
    g = value(client, g["id"], 10)
    g = value(client, g["id"], 18)  # тот же месяц — значение заменяется, не копится
    assert g["value"] == 18 and g["signal"]["text"] == "отстаём на 2\u00a0поста"
    lim = goal(client, name="Сервисы", kind="rate", target=20_000, unit="₽", period="month", direction="le")
    lim = value(client, lim["id"], 25_000)
    assert lim["signal"]["level"] == "red" and lim["signal"]["text"].startswith("превышено на 5")
    lim = value(client, lim["id"], 15_000)
    assert lim["signal"]["level"] == "behind" and lim["signal"]["text"].startswith("выше плана")
    w = goal(client, name="Неделя", kind="rate", target=7, unit="постов", period="week")
    assert w["bars"][-1]["start"] == "2026-12-21"  # понедельник
    future = goal(client, name="С января", kind="rate", target=30, unit="постов", period="month", since="2027-01-01")
    assert future["signal"]["level"] == "none"


# ---------------- держать уровень ----------------

def test_level_below_days(client, day):
    g = goal(client, name="Живые аккаунты", kind="level", target=80, unit="аккаунтов")
    assert g["signal"]["level"] == "none"
    for i, v in ((3, 85), (2, 78), (1, 77)):
        value(client, g["id"], v, day=iso(day - timedelta(days=i)))
    g = value(client, g["id"], 76)
    assert g["signal"]["text"] == "ниже порога 3 дня", g["signal"]
    assert g["gap_text"] == "не хватает 4\u00a0аккаунта"
    assert [b["value"] for b in g["bars"]][-4:] == [85, 78, 77, 76]
    assert "«Живые аккаунты»: 76\u00a0аккаунтов при пороге 80\u00a0аккаунтов, ниже порога 3 дня." in g["digest"]
    g = value(client, g["id"], 81)
    assert g["signal"]["text"] == "держим"


def test_level_by_registry_snapshots(client, day, db):
    from taskhub import goals as G
    from taskhub.models import GoalValue

    r = S_reg(db, "Акки", [{"name": "Логин", "kind": "text"}])
    for i in range(5):
        R.create_record(db, S.ME, r.id, {"Логин": f"a{i}"})
    db.commit()
    g = goal(client, name="Не меньше 8", kind="level", target=8, unit="", source={"type": "reg", "registry": "Акки"})
    with client.app.state.sessionmaker() as s:
        s.add(GoalValue(goal_id=g["id"], day=day - timedelta(days=1), value=6, auto=True))
        s.add(GoalValue(goal_id=g["id"], day=day - timedelta(days=2), value=9, auto=True))
        s.commit()
        assert G.tick(s)["snapshots"] == 1
        s.commit()
    g = client.get(f"/api/goals/{g['id']}").json()
    assert g["value"] == 5 and g["signal"]["text"] == "ниже порога 2 дня"


# ---------------- доля двух счётчиков ----------------

def test_ratio_low_data(client, day, db):
    r = S_reg(db, "Аккаунты2", [{"name": "Логин", "kind": "text"},
                                {"name": "Статус", "kind": "status", "opts": {"values": [{"v": "постинг", "c": "teal"},
                                                                                           {"v": "бан", "c": "red"}]}}])
    st = R.fields_of(db, r.id)[1]
    R.create_view(db, S.ME, r.id, "Постинг", [{"field_id": st.id, "op": "eq", "value": "постинг"}])
    for i in range(4):
        R.create_record(db, S.ME, r.id, {"Логин": f"p{i}", "Статус": "постинг" if i < 3 else "бан"})
    db.commit()
    g = goal(client, name="Выживаемость", kind="level", target=80, unit="%",
             source={"type": "ratio", "registry": "Аккаунты2", "num_view": "Постинг", "min_den": 10})
    assert g["signal"]["level"] == "low" and g["value"] == 75.0
    for i in range(8):
        R.create_record(db, S.ME, r.id, {"Логин": f"q{i}", "Статус": "постинг"})
    db.commit()
    g = client.get(f"/api/goals/{g['id']}").json()
    assert g["value"] == round(11 * 100 / 12, 1) and g["signal"]["text"] == "держим"


# ---------------- вехи ----------------

def test_milestones_measure_chains_overdue(client, day, db):
    g = goal(client, name="Машина", kind="accum", target=5_000_000, unit="₽", since=iso(day - timedelta(days=40)),
             deadline=iso(day + timedelta(days=300)))
    value(client, g["id"], 1)
    t1 = S.create_task(db, S.ME, "Прокси", day=day)
    t2 = S.create_task(db, S.ME, "Аккаунты", day=day)
    db.flush()
    ch = S.create_chain(db, S.ME, "П-05", [t1.id, t2.id])
    tpl = S.create_template(db, S.ME, "Партия", steps=[{"title": "Шаг А"}, {"title": "Шаг Б"}])
    db.commit()
    r = client.post(f"/api/goals/{g['id']}/milestones", json={
        "name": "100 живых аккаунтов", "day": iso(day + timedelta(days=40)), "why": "правила 2 и 3",
        "measure": {"target": 100, "direction": "ge", "source": {"type": "manual"}},
        "links": [{"type": "chain", "id": ch.id}, {"type": "template", "id": tpl.id, "label": "П-08"}]})
    assert r.status_code == 200, r.text
    g = r.json()
    m = g["milestones"][0]
    assert m["measure"]["plan"] == 50 and m["origin"] == "me"
    assert [l["type"] for l in m["links"]] == ["chain", "template"] and m["links"][1]["planned"] is True
    g = value(client, g["id"], 16, milestone_id=m["id"])
    m = g["milestones"][0]
    assert m["measure"]["text"] == "Сейчас 16 из 100 · по плану к сегодня 50"
    assert m["signal"]["text"] == "отстаём на 27 дней"
    # худший сигнал: накопление отстаёт сильнее — красное; веха — жёлтая
    assert g["signal"]["level"] == "red"
    # значок цели у задач цепочки на «Моём дне», полоса главной цели
    dp = client.get("/api/day").json()
    assert {i["title"]: (i["goal"] or {}).get("goal") for i in dp["items"]} == {"Прокси": "Машина", "Аккаунты": "Машина"}
    assert dp["goal"]["name"] == "Машина" and dp["goal"]["next_milestone"]["name"] == "100 живых аккаунтов"
    # веха без меры закрывается цепочкой
    r = client.post(f"/api/goals/{g['id']}/milestones", json={"name": "Цепочка", "day": iso(day + timedelta(days=10)),
                                                             "links": [{"type": "chain", "id": ch.id}]})
    ms = {x["name"]: x for x in r.json()["milestones"]}
    assert ms["Цепочка"]["done"] is False
    client.post(f"/api/tasks/{t1.id}/complete", json={})
    client.post(f"/api/tasks/{t2.id}/complete", json={})
    ms = {x["name"]: x for x in client.get(f"/api/goals/{g['id']}").json()["milestones"]}
    assert ms["Цепочка"]["done"] is True and ms["Цепочка"]["done_by"] == "chains"
    # просроченная веха — красный сигнал цели с её названием
    r = client.post(f"/api/goals/{g['id']}/milestones", json={"name": "Старая", "day": iso(day - timedelta(days=3))})
    g = r.json()
    old = next(x for x in g["milestones"] if x["name"] == "Старая")
    assert old["signal"]["text"] == "просрочена"
    # отметка вручную и откат
    r = client.patch(f"/api/milestones/{old['id']}", json={"done": True})
    assert next(x for x in r.json()["milestones"] if x["name"] == "Старая")["done_by"] == "manual"
    assert client.post(f"/api/journal/{last_group(client)}/undo", json={}).status_code == 200
    # удаление вехи откатывается
    client.delete(f"/api/milestones/{old['id']}")
    assert "Старая" not in [x["name"] for x in client.get(f"/api/goals/{g['id']}").json()["milestones"]]
    assert client.post(f"/api/journal/{last_group(client)}/undo", json={}).status_code == 200
    assert "Старая" in [x["name"] for x in client.get(f"/api/goals/{g['id']}").json()["milestones"]]


def test_overdue_milestone_makes_goal_red(client, day):
    g = goal(client, name="Подушка 600", kind="accum", target=600, unit="тыс.", since=iso(day - timedelta(days=10)),
             deadline=iso(day + timedelta(days=200)), value=600 * 10 / 210)
    assert g["signal"]["level"] in ("ok", "behind")
    r = client.post(f"/api/goals/{g['id']}/milestones", json={"name": "Первые 100", "day": iso(day - timedelta(days=1))})
    g = r.json()
    assert g["signal"]["level"] == "red" and g["signal"]["text"] == "веха «Первые 100» просрочена"
    assert g["color"] == "red"


# ---------------- главная цель, архив, проверки ----------------

def test_main_goal_and_archive(client, day):
    assert client.get("/api/day").json()["goal"] is None
    a = goal(client, name="А", kind="level", target=1)
    b = goal(client, name="Б", kind="level", target=1)
    assert a["is_main"] and not b["is_main"]
    assert client.post(f"/api/goals/{b['id']}/main").json()["is_main"] is True
    assert client.get(f"/api/goals/{a['id']}").json()["is_main"] is False
    assert client.get("/api/day").json()["goal"]["name"] == "Б"
    client.post(f"/api/goals/{b['id']}/close", json={"reached": False})
    lst = client.get("/api/goals").json()
    assert lst["main_id"] == a["id"] and lst["archive"][0]["state"] == "closed"
    client.post(f"/api/goals/{b['id']}/reopen")
    assert len(client.get("/api/goals").json()["goals"]) == 2
    assert client.get("/api/counts").json()["goals"] == 2


@pytest.mark.parametrize("body,err", [
    ({"name": "x", "kind": "accum", "target": 5}, "нужен срок"),
    ({"name": "x", "kind": "rate", "target": 5}, "за день, неделю или месяц"),
    ({"name": "x", "kind": "level", "target": "много"}, "нужно число"),
    ({"name": "x", "kind": "level", "target": 1, "colour": "red"}, "Нет такого поля"),
    ({"name": "", "kind": "level", "target": 1}, "Название"),
    ({"name": "x", "kind": "level", "target": 1, "source": {"type": "reg", "registry": "Нет такого"}}, "не найден"),
])
def test_validation(client, day, body, err):
    r = client.post("/api/goals", json=body)
    assert r.status_code in (400, 404) and err in r.json()["error"], r.text


def test_sum_needs_number_field(client, day, db):
    S_reg(db, "Доходы", [{"name": "Что", "kind": "text"}, {"name": "Сумма", "kind": "money"}])
    db.commit()
    r = client.post("/api/goals", json={"name": "x", "kind": "level", "target": 1,
                                        "source": {"type": "reg", "registry": "Доходы", "measure": "sum", "field": "Что"}})
    assert r.status_code == 400 and "сумму не посчитать" in r.json()["error"]
    r = client.post("/api/goals", json={"name": "Доход", "kind": "accum", "target": 1000, "unit": "₽",
                                        "deadline": iso(day + timedelta(days=10)),
                                        "source": {"type": "reg", "registry": "Доходы", "measure": "sum", "field": "Сумма"}})
    assert r.status_code == 200, r.text
    rid = R.find_registry(db, "Доходы").id
    R.create_record(db, S.ME, rid, {"Что": "a", "Сумма": "250"})
    R.create_record(db, S.ME, rid, {"Что": "b", "Сумма": 150})
    db.commit()
    assert client.get(f"/api/goals/{r.json()['id']}").json()["value"] == 400


def test_preview(client, day, db):
    _posts(db, {(2026, 12): 18})
    p = client.post("/api/goals/preview", json={"kind": "rate", "target": 30, "unit": "постов", "period": "month",
                                                "source": {"type": "reg", "registry": "Посты", "view": "Опубликованы"}}).json()
    assert p["value"] == 18 and p["signal"]["text"] == "отстаём на 2\u00a0поста" and len(p["bars"]) == 6
    p = client.post("/api/goals/preview", json={"kind": "accum", "target": 100, "deadline": iso(day + timedelta(days=10)),
                                                "value": 50}).json()
    assert p["value"] == 50 and p["of_text"] == "из 100"
    assert "error" in client.post("/api/goals/preview", json={"kind": "accum", "target": 100}).json()
    src = client.get("/api/goals/sources").json()
    assert src["registries"][0]["name"] == "Посты" and src["registries"][0]["views"][0]["name"] == "Опубликованы"
    assert src["registries"][0]["dates"][0]["name"] == "Дата публикации"
    with client.app.state.sessionmaker() as s:
        assert s.query(__import__("taskhub.models", fromlist=["Goal"]).Goal).count() == 0  # предпросмотр не сохраняет


def test_preview_of_existing_goal(client, day):
    g = goal(client, name="Посты руками", kind="rate", target=30, unit="постов", period="month")
    value(client, g["id"], 12)
    p = client.post("/api/goals/preview", json={"id": g["id"], "kind": "rate", "target": 40, "unit": "постов",
                                                "period": "month"}).json()
    assert p["value"] == 12 and p["target"] == 40 and p["id"] == g["id"]
    same = client.get(f"/api/goals/{g['id']}").json()
    assert same["target"] == 30 and same["value"] == 12 and same["name"] == "Посты руками"  # ничего не записано


def test_delete_goal_rejects_its_pending_cards(client, day):
    g = goal(client, name="Удаляемая", kind="level", target=1)
    res = call(client, "propose_changes", title="Веха", goal_id=g["id"], changes=[
        {"tool": "create_milestone", "args": {"goal_id": g["id"], "name": "В", "day": iso(day + timedelta(days=5))}}])["_data"]
    assert client.delete(f"/api/goals/{g['id']}").status_code == 200
    g2 = goal(client, name="Новая", kind="level", target=1)  # SQLite может отдать тот же номер
    assert client.get(f"/api/goals/{g2['id']}").json()["proposals"] == []
    card = next(p for p in client.get("/api/proposals?state=").json() if p["id"] == res["proposal_id"])
    assert card["state"] == "rejected" and card["error"] == "цель удалена"


def test_delete_goal_and_undo(client, day):
    g = goal(client, name="Удалить", kind="level", target=1)
    value(client, g["id"], 2)
    client.post(f"/api/goals/{g['id']}/milestones", json={"name": "В", "day": iso(day + timedelta(days=5))})
    assert client.delete(f"/api/goals/{g['id']}").status_code == 200
    assert client.get("/api/goals").json()["goals"] == []
    assert client.post(f"/api/journal/{last_group(client)}/undo", json={}).status_code == 200
    g2 = client.get(f"/api/goals/{g['id']}").json()
    assert g2["value"] == 2 and g2["milestones"][0]["name"] == "В" and g2["is_main"] is True


# ---------------- дайджест, MCP, «Подтвердить», задание Hermes ----------------

def test_digest_lines(client, day):
    goal(client, name="Главная", kind="level", target=10, unit="постов", value=4)
    goal(client, name="Вторая по плану", kind="level", target=1, value=5)
    goal(client, name="Вторая отстаёт", kind="level", target=10, value=1)
    text_ = client.get("/api/digest/morning").json()["text"]
    assert "Главная цель «Главная»: 4\u00a0поста при пороге 10\u00a0постов, ниже порога 1 день. Не хватает 6\u00a0постов." in text_
    assert "Цель «Вторая отстаёт»" in text_ and "Вторая по плану" not in text_


def test_mcp_goals(client, day):
    g = goal(client, name="Посты", kind="rate", target=30, unit="постов", period="month")
    tools = {t["name"] for t in __import__("test_mcp").rpc(client, "tools/list").json()["result"]["tools"]}
    assert {"list_goals", "get_goal", "set_goal_value"} <= tools
    res = call(client, "list_goals")["_data"]
    assert res["goals"][0]["name"] == "Посты" and res["goals"][0]["is_main"] is True
    res = call(client, "set_goal_value", goal_id=g["id"], value=18)["_data"]
    assert "18 из 30" in res["digest"]
    j = client.get("/api/journal").json()[0]
    assert j["actor"] == "hermes" and j["summary"] == "«Посты»: за декабрь — 18\u00a0постов"
    full = call(client, "get_goal", goal_id=g["id"])["_data"]
    assert full["values"][0]["value"] == 18 and full["kind"] == "rate"
    # вехи — только через «Подтвердить», карточка на странице цели
    res = call(client, "propose_changes", title="Вехи по правилам", goal_id=g["id"], changes=[
        {"tool": "create_milestone", "args": {"goal_id": g["id"], "name": "Темп 60 в месяц", "day": "2027-03-01",
                                              "why": "правило 1: раскачка 3 месяца"}}])["_data"]
    page = client.get(f"/api/goals/{g['id']}").json()
    assert page["proposals"][0]["id"] == res["proposal_id"] and page["milestones"] == []
    card = next(p for p in client.get("/api/proposals").json() if p["id"] == res["proposal_id"])
    assert card["goal_id"] == g["id"] and card["changes"][0]["why"] == "правило 1: раскачка 3 месяца"  # «Откуда даты»
    assert client.post(f"/api/proposals/{res['proposal_id']}/accept", json={}).status_code == 200
    m = client.get(f"/api/goals/{g['id']}").json()["milestones"][0]
    assert m["name"] == "Темп 60 в месяц" and m["origin"] == "hermes" and m["why"].startswith("правило 1")
    # MCP day_plan видит главную цель
    assert call(client, "day_plan")["_data"]["main_goal"]["name"] == "Посты"


def test_goal_proposals_in_day_when_hard(client, day):
    g = goal(client, name="Жёсткая", kind="level", target=5)
    call(client, "propose_changes", title="Запустить партию", goal_id=g["id"],
         changes=[{"tool": "create_task", "args": {"title": "Запустить П-08", "day": iso(day)}}])
    assert client.get("/api/day").json()["goal_proposals"] == []
    client.patch("/api/settings", json={"goal_push": "hard"})
    assert client.get("/api/day").json()["goal_proposals"][0]["title"] == "Запустить партию"


def test_goal_proposal_is_a_line_of_morning_digest(client, day, db):
    """Предложение по цели — в утреннем дайджесте: сутки, а при «жёстко» — каждое утро, пока не решено."""
    from taskhub.models import Proposal, utcnow

    g = goal(client, name="Посты", kind="level", target=5)
    pid = call(client, "propose_changes", title="Запустить партию в четверг", goal_id=g["id"],
               changes=[{"tool": "create_task", "args": {"title": "Запустить П-08", "day": iso(day)}}])["_data"]["proposal_id"]
    line = "По цели «Посты» Гермес предлагает: «Запустить партию в четверг» — подтвердите или отклоните в Task Hub."

    def morning():
        return client.get("/api/digest/morning").json()["text"].split("\n")

    assert line in morning()
    db.get(Proposal, pid).created_at = utcnow() - timedelta(days=2)
    db.commit()
    assert line not in morning()  # раз в день: вчера уже показали
    client.patch("/api/settings", json={"goal_push": "hard"})
    assert line in morning()
    assert client.post(f"/api/proposals/{pid}/reject").status_code == 200
    assert line not in morning()


def test_goals_job_follows_push(hclient, happ, fake_hermes):
    from taskhub.digest import PREFIX

    happ.state.digests.run_async = lambda: None
    hclient.post("/api/digest/sync")
    names = {j["name"] for j in fake_hermes.STATE["jobs"].values()}
    assert PREFIX + "Цели" not in names  # целей нет — задания нет
    hclient.post("/api/goals", json={"name": "Посты", "kind": "level", "target": 3})
    hclient.post("/api/digest/sync")
    jobs = {j["name"]: j for j in fake_hermes.STATE["jobs"].values()}
    job = jobs[PREFIX + "Цели"]
    # за 15 минут до утреннего дайджеста (08:30), без Telegram: предложение покажет сам дайджест
    assert job["schedule"]["expr"] == "15 8 * * *" and job["deliver"] == "local"
    assert "[SILENT]" in job["prompt"] and "list_goals" in job["prompt"]
    hclient.patch("/api/settings", json={"goal_push": "hard"})
    hclient.post("/api/digest/sync")
    assert PREFIX + "Цели" in {j["name"] for j in fake_hermes.STATE["jobs"].values()}
    hclient.patch("/api/settings", json={"goal_push": "soft"})
    hclient.post("/api/digest/sync")
    assert PREFIX + "Цели" not in {j["name"] for j in fake_hermes.STATE["jobs"].values()}


def test_replan_sends_prompt_to_hermes(hclient, fake_hermes):
    g = hclient.post("/api/goals", json={"name": "Машина", "kind": "accum", "target": 5, "deadline": "2027-12-12",
                                         "rules": "Раскачка 6 месяцев"}).json()
    r = hclient.post(f"/api/goals/{g['id']}/replan")
    assert r.status_code == 200 and r.json()["state"] in ("started", "queued"), r.text


def test_add_missing_columns(tmp_path):
    from taskhub.db import add_missing_columns

    eng = create_engine(f"sqlite:///{tmp_path / 'old.sqlite3'}")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE proposal (id INTEGER PRIMARY KEY, title VARCHAR(200), task_id INTEGER, changes JSON, "
                       "state VARCHAR(10), source VARCHAR(12), created_at DATETIME, decided_at DATETIME, "
                       "group_id VARCHAR(32), error VARCHAR(300))"))
    assert add_missing_columns(eng) == ["proposal.goal_id", "proposal.article_id", "proposal.outcome"]
    assert "goal_id" in {c["name"] for c in inspect(eng).get_columns("proposal")}
    assert add_missing_columns(eng) == []
