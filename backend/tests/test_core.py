"""Ядро: задачи, цепочки и блокировки, шаблон на дату, чек-лист с подпунктами, переносы, история и откат."""
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from taskhub import clock, services as S


def mk_type(c, name="Подготовка", **kw):
    body = {"name": name, "default_title": "Подготовить {N} аккаунтов", "hint": "Шаг 1\nШаг 2",
            "checklist": [{"text": "Завести {N} почт", "estimate_min": 20}, {"text": "Профили", "hermes_can": True}],
            "estimate_min": 120, "part": "morning"}
    body.update(kw)
    r = c.post("/api/types", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def mk_template(c):
    t1 = mk_type(c, "Прокси", default_title="Проверить прокси", checklist=[])
    t2 = mk_type(c)
    t3 = mk_type(c, "Прогрев", default_title="Прогрев {N}", checklist=[], part="day")
    r = c.post("/api/templates", json={"name": "Партия", "steps": [
        {"type_id": t1["id"], "short": "Прокси", "day_offset": 0, "link_hard": True},
        {"type_id": t2["id"], "short": "Аккаунты", "day_offset": 0, "link_hard": False},
        {"type_id": t3["id"], "short": "Прогрев", "day_offset": 1, "duration_days": 5},
    ]})
    assert r.status_code == 200, r.text
    return r.json()


# ---------- задачи ----------

def test_create_task_states(client, today):
    a = client.post("/api/tasks", json={"title": "На сегодня", "day": today.isoformat(), "part": "day"}).json()
    b = client.post("/api/tasks", json={"title": "Когда-нибудь"}).json()
    i = client.post("/api/tasks", json={"title": "Мысль", "kind": "idea", "day": today.isoformat()}).json()
    assert a["state"] == "planned" and b["state"] == "backlog" and i["state"] == "backlog" and i["day"] is None
    assert client.post("/api/tasks", json={"title": "  "}).status_code == 400
    assert client.post("/api/tasks", json={"title": "x", "part": "noon"}).status_code == 400
    assert client.post("/api/tasks", json={"title": "x", "time": "25:00"}).status_code == 400

    day = client.get("/api/day").json()
    assert [x["title"] for x in day["items"]] == ["На сегодня"]
    c = client.get("/api/counts").json()
    assert (c["backlog"], c["ideas"]) == (1, 1)

    r = client.patch(f"/api/tasks/{b['id']}", json={"day": today.isoformat()}).json()
    assert r["state"] == "planned"
    r = client.post(f"/api/tasks/{b['id']}/backlog").json()
    assert r["state"] == "backlog" and r["day"] is None
    r = client.post(f"/api/tasks/{b['id']}/plan", json={"day": (today + timedelta(days=2)).isoformat(), "part": "evening"}).json()
    assert r["state"] == "planned" and r["part"] == "evening"
    assert client.patch(f"/api/tasks/{b['id']}", json={"state": "done"}).status_code == 400
    assert client.post(f"/api/tasks/{b['id']}/archive").json()["state"] == "archived"
    assert client.delete(f"/api/tasks/{a['id']}").status_code == 200
    assert client.get(f"/api/tasks/{a['id']}").status_code == 404


def test_type_fills_task(client, today):
    t = mk_type(client)
    r = client.post("/api/tasks", json={"type_id": t["id"], "day": today.isoformat()}).json()
    assert r["title"] == "Подготовить {N} аккаунтов"  # без N подстановки нет
    assert r["estimate_min"] == 120 and r["part"] == "morning"
    assert [i["text"] for i in r["items"]] == ["Завести {N} почт", "Профили"]
    assert r["items"][1]["hermes_can"] is True
    assert r["hint"]["source"] == "type" and r["hint"]["text"].startswith("Шаг 1")


# ---------- шаблон, цепочка, блокировки ----------

def test_template_run_and_blocking(client, today):
    tpl = mk_template(client)
    start = today + timedelta(days=1)
    prev = client.get(f"/api/templates/{tpl['id']}/preview", params={"start": start.isoformat(), "n": 20}).json()
    assert [p["title"] for p in prev] == ["Проверить прокси", "Подготовить 20 аккаунтов", "Прогрев 20"]
    assert prev[2]["day"] == (start + timedelta(days=1)).isoformat()
    assert prev[2]["until_day"] == (start + timedelta(days=5)).isoformat()

    ch = client.post(f"/api/templates/{tpl['id']}/run", json={"start": start.isoformat(), "name": "П-07", "n": 20}).json()
    assert ch["name"] == "П-07" and ch["total"] == 3 and ch["done"] == 0
    s1, s2, s3 = ch["steps"]
    assert (s1["status"], s2["status"], s3["status"]) == ("current", "waiting", "planned")
    assert s1["label"] == "Прокси"

    t2 = client.get(f"/api/tasks/{s2['id']}").json()
    assert [i["text"] for i in t2["items"]] == ["Завести 20 почт", "Профили"]
    assert t2["blocked_by"][0]["hard"] is True and t2["blocks"][0]["hard"] is False
    assert t2["chain"] == {"id": ch["id"], "name": "П-07", "pos": 2, "total": 3, "label": "Аккаунты"}

    # шаг 2 ждёт шаг 1 по жёсткой связи
    r = client.post(f"/api/tasks/{s2['id']}/complete")
    assert r.status_code == 409 and "Проверить прокси" in r.json()["error"]
    r = client.post(f"/api/tasks/{s1['id']}/complete").json()
    assert r["state"] == "done" and r["freed"] == [{"id": s2["id"], "title": "Подготовить 20 аккаунтов"}]
    # мягкая связь: шаг 3 можно закрыть раньше шага 2
    assert client.post(f"/api/tasks/{s3['id']}/complete").status_code == 200

    day = client.get("/api/day", params={"d": start.isoformat()}).json()
    assert {x["title"] for x in day["items"]} == {"Проверить прокси", "Подготовить 20 аккаунтов"}
    warm = client.get("/api/day", params={"d": (start + timedelta(days=3)).isoformat()}).json()
    assert [x["title"] for x in warm["items"]] == ["Прогрев 20"]  # многодневный шаг виден каждый день
    assert client.get(f"/api/chains/{ch['id']}").json()["done"] == 2
    assert client.get("/api/templates").json()[0]["runs"] == 1


def test_manual_chain_and_cycle(client):
    a = client.post("/api/tasks", json={"title": "A"}).json()
    b = client.post("/api/tasks", json={"title": "B"}).json()
    ch = client.post("/api/chains", json={"name": "Переезд", "task_ids": [a["id"], b["id"]]}).json()
    assert ch["template"] is None and [s["title"] for s in ch["steps"]] == ["A", "B"]
    r = client.post("/api/links", json={"blocker_id": b["id"], "blocked_id": a["id"]})
    assert r.status_code == 400 and "круг" in r.json()["error"]
    assert client.post("/api/links", json={"blocker_id": a["id"], "blocked_id": a["id"]}).status_code == 400


# ---------- чек-лист ----------

def test_checklist_subitems(client):
    t = client.post("/api/tasks", json={"title": "Аккаунты"}).json()
    r = client.post(f"/api/tasks/{t['id']}/items", json={"text": "Завести 2 почты", "estimate_min": 20}).json()
    parent = r["items"][0]
    r = client.post(f"/api/tasks/{t['id']}/items", json={"text": "a@x", "parent_id": parent["id"]}).json()
    r = client.post(f"/api/tasks/{t['id']}/items", json={"text": "b@x", "parent_id": parent["id"]}).json()
    kids = r["items"][0]["children"]
    assert [k["text"] for k in kids] == ["a@x", "b@x"] and r["items"][0]["progress"] == [0, 2]
    deep = client.post(f"/api/tasks/{t['id']}/items", json={"text": "глубже", "parent_id": kids[0]["id"]})
    assert deep.status_code == 400

    client.post(f"/api/items/{kids[0]['id']}/check", json={"done": True})
    r = client.post(f"/api/items/{kids[1]['id']}/check", json={"done": True}).json()
    assert r["items"][0]["done"] is True  # все подпункты — пункт готов
    r = client.post(f"/api/items/{kids[1]['id']}/check", json={"done": False}).json()
    assert r["items"][0]["done"] is False and r["items"][0]["progress"] == [1, 2]

    r = client.patch(f"/api/items/{parent['id']}", json={"done_note": "a — готова, b — нет SMS"}).json()
    assert r["items"][0]["done_note"] == "a — готова, b — нет SMS"
    r = client.patch(f"/api/items/{parent['id']}", json={"assignee": "hermes"}).json()
    assert r["items"][0]["assignee"] == "hermes" and r["checklist"]["hermes"] == 1
    assert client.patch(f"/api/items/{parent['id']}", json={"assignee": "bob"}).status_code == 400
    r = client.delete(f"/api/items/{parent['id']}").json()
    assert r["items"] == []


# ---------- переносы ----------

def test_carry_at_midnight(client, today):
    tomorrow = today + timedelta(days=1)
    a = client.post("/api/tasks", json={"title": "Не успел", "day": today.isoformat()}).json()
    b = client.post("/api/tasks", json={"title": "Сделал", "day": today.isoformat()}).json()
    w = client.post("/api/tasks", json={"title": "Прогрев", "day": today.isoformat(),
                                        "until_day": (today + timedelta(days=3)).isoformat()}).json()
    client.post(f"/api/tasks/{b['id']}/complete")

    r = client.post("/api/dev/today", json={"day": tomorrow.isoformat()}).json()
    assert r == {"today": tomorrow.isoformat(), "carried": 1}
    t = client.get(f"/api/tasks/{a['id']}").json()
    assert t["state"] == "carry" and t["carried_from"] == today.isoformat() and t["carry_count"] == 1
    assert client.get(f"/api/tasks/{w['id']}").json()["state"] == "planned"  # многодневная ещё идёт
    day = client.get("/api/day").json()
    assert [x["title"] for x in day["carry"]] == ["Не успел"] and [x["title"] for x in day["items"]] == ["Прогрев"]
    j = client.get("/api/journal").json()[0]
    assert (j["actor"], j["source"], j["tool"]) == ("system", "schedule", "tasks.carry")

    # второй запуск ничего не трогает
    assert client.post("/api/dev/today", json={"day": tomorrow.isoformat()}).json()["carried"] == 0

    assert client.post("/api/carry/resolve-all", json={"to": "today"}).json() == {"moved": 1}
    t = client.get(f"/api/tasks/{a['id']}").json()
    assert t["state"] == "planned" and t["day"] == tomorrow.isoformat()
    # снова не закрыл — второй перенос
    client.post("/api/dev/today", json={"day": (tomorrow + timedelta(days=1)).isoformat()})
    assert client.get(f"/api/tasks/{a['id']}").json()["carry_count"] == 2
    assert client.post("/api/carry/resolve-all", json={"to": "backlog"}).json() == {"moved": 1}
    assert client.get(f"/api/tasks/{a['id']}").json()["state"] == "backlog"


def test_today_follows_timezone(db):
    # Киритимати UTC+14 и Паго-Паго UTC−11 — всегда разные даты
    clock.set_today(ZoneInfo("UTC"), None)
    S.update_settings(db, S.ME, {"tz": "Pacific/Kiritimati"})
    east = S.today(db)
    S.update_settings(db, S.ME, {"tz": "Pacific/Pago_Pago"})
    west = S.today(db)
    # пояса расходятся на 25 часов: обычно день разницы, с 10:00 до 11:00 UTC — два
    assert timedelta(days=1) <= east - west <= timedelta(days=2)


def test_settings_validation(client):
    assert client.patch("/api/settings", json={"nope": 1}).status_code == 400
    assert client.patch("/api/settings", json={"tz": "Mars/Base"}).status_code == 400
    r = client.patch("/api/settings", json={"digest_morning": "08:00"}).json()
    assert r["digest_morning"] == "08:00" and r["tz"] == "Asia/Yekaterinburg"


# ---------- подсказки типа ----------

def test_hint_versions_and_done_task_keeps_version(client, today):
    t = mk_type(client)
    task = client.post("/api/tasks", json={"type_id": t["id"], "title": "X", "day": today.isoformat()}).json()
    client.post(f"/api/tasks/{task['id']}/complete")
    client.patch(f"/api/types/{t['id']}", json={"hint": "Новая подсказка"})
    tt = client.get(f"/api/types/{t['id']}").json()
    assert tt["hint_version"] == 2
    hv = client.get(f"/api/types/{t['id']}/hints").json()
    assert [h["version"] for h in hv] == [2, 1] and hv[1]["text"] == "Шаг 1\nШаг 2"
    done = client.get(f"/api/tasks/{task['id']}").json()
    assert done["hint"]["version"] == 1 and done["hint"]["text"] == "Шаг 1\nШаг 2"
    fresh = client.post("/api/tasks", json={"type_id": t["id"], "title": "Y"}).json()
    assert fresh["hint"]["text"] == "Новая подсказка"


# ---------- история и откат ----------

def last_group(client, **params):
    return client.get("/api/journal", params=params).json()[0]


def test_undo_update(client):
    t = client.post("/api/tasks", json={"title": "Было"}).json()
    client.patch(f"/api/tasks/{t['id']}", json={"title": "Стало"})
    g = last_group(client)
    assert g["summary"] == "Изменил задачу «Было»" and g["changes"][0]["before"] == {"title": "Было"}
    r = client.post(f"/api/journal/{g['group_id']}/undo")
    assert r.status_code == 200
    assert client.get(f"/api/tasks/{t['id']}").json()["title"] == "Было"
    j = client.get("/api/journal").json()
    assert j[0]["undo_of"] == g["group_id"] and j[1]["undone_by"] == j[0]["group_id"]
    assert client.post(f"/api/journal/{g['group_id']}/undo").status_code == 400  # уже откачено


def test_undo_conflict_needs_force(client, db):
    t = client.post("/api/tasks", json={"title": "Исходное"}).json()
    S.update_task(db, S.Who("hermes", "mcp"), t["id"], title="От Гермеса")
    db.commit()
    hermes_group = last_group(client, actor="hermes")
    client.patch(f"/api/tasks/{t['id']}", json={"title": "Моё"})
    r = client.post(f"/api/journal/{hermes_group['group_id']}/undo")
    assert r.status_code == 409
    c = r.json()["conflicts"][0]
    assert c["field"] == "title" and c["current"] == "Моё" and c["restore"] == "Исходное"
    assert client.get(f"/api/tasks/{t['id']}").json()["title"] == "Моё"  # без подтверждения ничего не меняется
    assert client.post(f"/api/journal/{hermes_group['group_id']}/undo", json={"force": True}).status_code == 200
    assert client.get(f"/api/tasks/{t['id']}").json()["title"] == "Исходное"


def test_undo_delete_restores_everything(client, today):
    a = client.post("/api/tasks", json={"title": "A", "day": today.isoformat()}).json()
    t = client.post("/api/tasks", json={"title": "Удаляемая", "day": today.isoformat()}).json()
    client.post("/api/links", json={"blocker_id": a["id"], "blocked_id": t["id"]})
    p = client.post(f"/api/tasks/{t['id']}/items", json={"text": "Пункт"}).json()["items"][0]
    client.post(f"/api/tasks/{t['id']}/items", json={"text": "Подпункт", "parent_id": p["id"]})
    client.patch(f"/api/items/{p['id']}", json={"done_note": "заметка"})
    client.post(f"/api/tasks/{t['id']}/comments", json={"text": "Комментарий"})
    before = client.get(f"/api/tasks/{t['id']}").json()

    client.delete(f"/api/tasks/{t['id']}")
    g = last_group(client)
    assert client.post(f"/api/journal/{g['group_id']}/undo").status_code == 200
    after = client.get(f"/api/tasks/{t['id']}").json()
    for k in ("title", "state", "day", "items", "blocked_by"):
        assert after[k] == before[k], k
    assert [c["text"] for c in after["comments"]] == ["Комментарий"]


def test_undo_template_run_removes_chain(client, today):
    tpl = mk_template(client)
    ch = client.post(f"/api/templates/{tpl['id']}/run", json={"start": today.isoformat(), "name": "П-01", "n": 5}).json()
    g = last_group(client)
    assert g["tool"] == "templates.run" and len(g["task_ids"]) == 3
    assert client.post(f"/api/journal/{g['group_id']}/undo").status_code == 200
    assert client.get(f"/api/chains/{ch['id']}").status_code == 404
    assert client.get("/api/day").json()["items"] == []
    assert client.get("/api/journal", params={"task_id": ch["steps"][0]["id"]}).json()[0]["undo_of"] == g["group_id"]


def test_undo_created_then_changed_is_conflict(client):
    client.post("/api/tasks", json={"title": "Новая"})
    g = last_group(client)
    tid = g["task_ids"][0]
    client.patch(f"/api/tasks/{tid}", json={"title": "Поменял"})
    r = client.post(f"/api/journal/{g['group_id']}/undo")
    assert r.status_code == 409
    assert client.post(f"/api/journal/{g['group_id']}/undo", json={"force": True}).status_code == 200
    assert client.get(f"/api/tasks/{tid}").status_code == 404


def test_demo_seed(client, db):
    from taskhub.seed import seed_demo

    seed_demo(db)
    db.commit()
    day = client.get("/api/day").json()
    assert day["counts"]["waiting"] >= 1 and len(day["carry"]) == 3 and day["now_id"]
    task = client.get(f"/api/tasks/{day['now_id']}").json()
    mails = task["items"][0]
    assert mails["progress"] == [2, 8] and mails["done_note"]
    assert client.get("/api/journal", params={"actor": "hermes"}).json()
