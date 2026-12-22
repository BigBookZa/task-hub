"""Этап 6: цель «результат по вехам» — не число, а итог. Прогресс — доля отмеченных вех, срок необязателен,
«отстаём» — прошла дата следующей вехи, а она не отмечена; создание с вехами одной группой; Гермес отмечает веху."""
from datetime import timedelta

from test_goals import TODAY, day, goal, iso, last_group  # noqa: F401 — фикстура day
from test_mcp import call


def ms(names_days):
    return [{"name": n, "day": iso(TODAY + timedelta(days=d)) if d is not None else ""} for n, d in names_days]


def test_result_progress_signal_and_digest(client, day, db):
    g = goal(client, name="Английский до B1", kind="result", target=999, unit="баллов",
             milestones=ms([("A1: базовый курс", -40), ("Тест A2", 10), ("", None), ("Тест B1", 200)]))
    assert g["kind"] == "result" and g["kind_text"] == "результат по вехам" and g["deadline"] is None
    assert g["target"] == 0 and g["unit"] == "" and g["source"] == {"type": "manual"}  # число не нужно
    assert [m["name"] for m in g["milestones"]] == ["A1: базовый курс", "Тест A2", "Тест B1"]
    assert (g["value_text"], g["of_text"], g["label"]) == ("0", "из 3 вех", "пройдено")
    # первая веха просрочена без отметки — отстаём
    assert g["signal"]["level"] == "red" and g["signal"]["text"] == "веха «A1: базовый курс» просрочена на 40 дней"
    assert g["sub"] == "без срока — по вехам"
    # создание с вехами — одна группа в журнале, откат убирает цель вместе с вехами
    j = client.get("/api/journal").json()[0]
    assert j["summary"] == "Новая цель «Английский до B1»" and {c["entity"] for c in j["changes"]} >= {"goal", "milestone"}
    a1 = g["milestones"][0]["id"]
    r = client.patch(f"/api/milestones/{a1}", json={"done": True})
    assert r.status_code == 200, r.text
    g = client.get(f"/api/goals/{g['id']}").json()
    assert (g["value_text"], g["of_text"]) == ("1", "из 3 вех") and abs(g["progress"] - 1 / 3) < 1e-9
    assert g["signal"]["text"] == "успеваем" and g["need_text"].startswith("следующая веха «Тест A2» к ")
    assert g["digest"] == "«Английский до B1»: 1 из 3 вех, следующая — Тест A2 к 31.12."
    # значение у такой цели не вносится
    r = client.post(f"/api/goals/{g['id']}/value", json={"value": 5})
    assert r.status_code == 400 and "по вехам" in r.json()["error"]
    # все вехи отмечены — достигнута; по расписанию уходит в архив
    for m in g["milestones"][1:]:
        assert client.patch(f"/api/milestones/{m['id']}", json={"done": True}).status_code == 200
    g = client.get(f"/api/goals/{g['id']}").json()
    assert g["signal"]["level"] == "done" and g["progress"] == 1
    from taskhub import goals as G

    assert G.tick(db)["reached"] == 1
    db.commit()
    assert client.get("/api/goals").json()["archive"][0]["state"] == "reached"
    assert "Поздравляю: цель «Английский до B1» достигнута — все 3 вехи пройдены." in client.get(
        "/api/digest/morning").json()["text"]


def test_result_with_deadline_and_no_milestones(client, day):
    g = goal(client, name="Кулинарный курс", kind="result", deadline=iso(TODAY + timedelta(days=100)))
    assert g["signal"]["level"] == "none" and g["of_text"] == "из 0 вех" and g["sub"].startswith("срок ")
    assert g["digest"] == "«Кулинарный курс»: вех ещё нет — разложите цель на вехи."
    r = client.post(f"/api/goals/{g['id']}/milestones", json={"name": "Модуль 1", "day": iso(TODAY + timedelta(days=5))})
    assert r.status_code == 200, r.text
    g = client.get(f"/api/goals/{g['id']}").json()
    assert g["of_text"] == "из 1 вехи" and g["signal"]["text"] == "успеваем"
    # у вехи без даты — понятная ошибка, цель не создаётся
    r = client.post("/api/goals", json={"name": "X", "kind": "result", "milestones": [{"name": "без даты"}]})
    assert r.status_code == 400 and "нужна дата" in r.json()["error"]
    assert [x["name"] for x in client.get("/api/goals").json()["goals"]] == ["Кулинарный курс"]


def test_result_undo_create(client, day):
    goal(client, name="Речь", kind="result", milestones=ms([("10 выступлений", 30)]))
    assert client.post(f"/api/journal/{last_group(client)}/undo", json={}).status_code == 200
    assert client.get("/api/goals").json()["goals"] == []


def test_result_preview(client, day):
    p = client.post("/api/goals/preview", json={"name": "Английский", "kind": "result",
                                                 "milestones": ms([("A1", 10), ("A2", 60)])}).json()
    assert p.get("error") is None, p
    assert (p["value_text"], p["of_text"], p["signal"]["text"]) == ("0", "из 2 вех", "успеваем")
    assert p["digest"] == "«Английский»: 0 из 2 вех, следующая — A1 к 31.12."
    assert client.get("/api/goals").json()["goals"] == []  # предпросмотр ничего не пишет


def test_mcp_marks_milestone(client, day):
    g = goal(client, name="Английский до B1", kind="result", milestones=ms([("Тест A2", 5), ("Тест B1", 90)]))
    tools = {t["name"] for t in __import__("test_mcp").rpc(client, "tools/list").json()["result"]["tools"]}
    assert "set_milestone_done" in tools
    res = call(client, "set_milestone_done", milestone_id=g["milestones"][0]["id"])["_data"]
    assert "1 из 2 вех" in res["digest"]
    j = client.get("/api/journal").json()[0]
    assert j["actor"] == "hermes" and j["summary"] == "Веха «Тест A2» выполнена"
    # создать такую цель Гермес может только через «Подтвердить»
    res = call(client, "propose_changes", title="Новая цель", changes=[
        {"tool": "create_goal", "args": {"name": "Курс", "kind": "result", "milestones": ms([("Модуль 1", 7)])}}])["_data"]
    assert client.post(f"/api/proposals/{res['proposal_id']}/accept", json={}).status_code == 200
    made = next(x for x in client.get("/api/goals").json()["goals"] if x["name"] == "Курс")
    assert made["kind"] == "result" and made["milestones_count"] == 1
