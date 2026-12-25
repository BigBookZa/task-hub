"""Вставленный список задач (1.8.4): одно действие в журнале, «Отменить» убирает все, ошибка в строке — ни одной."""
from __future__ import annotations

from datetime import timedelta

import pytest

from taskhub import services as S


def post(client, tasks):
    return client.post("/api/tasks/bulk", json={"tasks": tasks})


def total(client) -> int:
    return len(client.get("/api/tasks").json())


def test_list_is_one_action_and_undo_removes_all(client, today):
    tomorrow = (today + timedelta(days=1)).isoformat()
    was = total(client)
    r = post(client, [
        {"title": "Созвон с провайдером", "day": tomorrow, "time": "15:30", "part": "day", "estimate_min": 20},
        {"title": "Продлить домен", "day": today.isoformat()},
        {"title": "Разобрать почту"},
    ])
    assert r.status_code == 200, r.text
    ids = r.json()["ids"]
    assert len(ids) == 3 and total(client) == was + 3
    a, b, c = (client.get(f"/api/tasks/{i}").json() for i in ids)
    assert (a["day"], a["time"], a["part"], a["estimate_min"], a["state"]) == (tomorrow, "15:30", "day", 20, "planned")
    assert (b["day"], b["time"]) == (today.isoformat(), None)
    assert (c["day"], c["state"]) == (None, "backlog")

    g = client.get("/api/journal", params={"actor": "me"}).json()[0]
    assert g["summary"] == "Создал списком 3 задачи"
    assert client.post(f"/api/journal/{g['group_id']}/undo", json={}).status_code == 200
    assert total(client) == was
    assert all(client.get(f"/api/tasks/{i}").status_code == 404 for i in ids)


def test_type_fills_hint_and_checklist_for_each(client):
    tt = client.post("/api/types", json={"name": "Созвон", "hint": "Записать итоги", "estimate_min": 30,
                                         "checklist": [{"text": "Повестка"}]}).json()
    ids = post(client, [{"title": "С провайдером", "type_id": tt["id"]},
                        {"title": "С банком", "type_id": tt["id"], "estimate_min": 45}]).json()["ids"]
    a, b = (client.get(f"/api/tasks/{i}").json() for i in ids)
    assert [x["text"] for x in a["items"]] == ["Повестка"] == [x["text"] for x in b["items"]]
    assert (a["estimate_min"], b["estimate_min"]) == (30, 45)  # своя оценка важнее оценки типа


@pytest.mark.parametrize("bad, text", [
    ({"title": "  "}, "Строка 2: Название не может быть пустым"),
    ({"title": "Созвон", "time": "25:00"}, "Строка 2: Время в формате ЧЧ:ММ"),
    ({"title": "Созвон", "when": "завтра"}, "Строка 2: Неизвестное поле: when"),
    ("просто строка", "Строка 2: Название не может быть пустым"),
])
def test_one_bad_row_creates_nothing(client, bad, text):
    was = total(client)
    r = post(client, [{"title": "Хорошая"}, bad])
    assert r.status_code == 400 and text in r.text, r.text
    assert total(client) == was


def test_past_day_empty_and_too_long_lists_are_refused(client, today):
    was = total(client)
    r = post(client, [{"title": "Хорошая"}, {"title": "Вчерашняя", "day": (today - timedelta(days=1)).isoformat()}])
    assert r.status_code == 400 and "Прошлый день" in r.text
    assert post(client, []).status_code == 400
    assert client.post("/api/tasks/bulk", json={}).status_code == 400
    r = post(client, [{"title": f"Задача {i}"} for i in range(S.MAX_BULK + 1)])
    assert r.status_code == 400 and "не больше 100" in r.text
    assert total(client) == was
    assert len(post(client, [{"title": f"Задача {i}"} for i in range(S.MAX_BULK)]).json()["ids"]) == 100


@pytest.mark.parametrize("n, word", [(1, "1 задачу"), (2, "2 задачи"), (5, "5 задач"), (11, "11 задач"), (21, "21 задачу")])
def test_journal_wording(client, n, word):
    assert post(client, [{"title": f"Задача {i}"} for i in range(n)]).status_code == 200
    assert client.get("/api/journal", params={"actor": "me"}).json()[0]["summary"] == f"Создал списком {word}"
