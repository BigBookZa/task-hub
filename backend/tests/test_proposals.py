"""«Подтвердить»: предложение по MCP ничего не меняет; «Подтвердить» — одна группа журнала и одно «Откатить»;
«Изменить» убирает и правит пункты; ошибка не применяет ничего; ссылки $N; «Не надо»."""
from test_mcp import call, init


def task(client, title="Подготовить 20 аккаунтов"):
    return client.post("/api/tasks", json={"title": title}).json()


def items(client, tid):
    return [i["text"] for i in client.get(f"/api/tasks/{tid}").json()["items"]]


def test_propose_changes_waits_for_confirm(client):
    t = task(client)
    init(client)
    res = call(client, "propose_changes", title="Чек-лист на 8 аккаунтов", task_id=t["id"], changes=[
        {"tool": "add_checklist_item", "args": {"task_id": t["id"], "text": "Завести 8 почт", "estimate_min": 20},
         "label": "Завести 8 почт"},
        {"tool": "mcp__taskhub__add_checklist_item", "args": {"task_id": t["id"], "text": "Профили в антидетекте"}},
        {"tool": "add_checklist_item", "args": {"task_id": t["id"], "text": "Проверить отпечатки"}},
    ])
    assert not res.get("isError"), res
    pid = res["_data"]["proposal_id"]
    assert items(client, t["id"]) == []  # пока не подтвердили — ничего
    assert client.get("/api/counts").json()["proposals"] == 1
    p = client.get("/api/proposals", params={"task_id": t["id"]}).json()[0]
    assert p["title"] == "Чек-лист на 8 аккаунтов" and p["state"] == "pending"
    assert [c["label"] for c in p["changes"]] == ["Завести 8 почт", "Профили в антидетекте", "Проверить отпечатки"]
    assert p["changes"][0]["estimate_min"] == 20 and p["changes"][0]["editable"] == "text"

    # «Изменить»: второй пункт убрали, третий переписали
    r = client.post(f"/api/proposals/{pid}/accept", json={"skip": [1], "edits": {"2": "Проверить отпечатки и WebRTC"}})
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "accepted"
    assert items(client, t["id"]) == ["Завести 8 почт", "Проверить отпечатки и WebRTC"]
    gid = r.json()["group_id"]
    g = next(x for x in client.get("/api/journal").json() if x["group_id"] == gid)
    assert g["actor"] == "hermes" and g["summary"] == "Чек-лист на 8 аккаунтов" and g["count"] == 2
    assert client.get("/api/counts").json()["proposals"] == 0
    # одно «Откатить» возвращает всё
    assert client.post(f"/api/journal/{gid}/undo", json={}).status_code == 200
    assert items(client, t["id"]) == []
    # второй раз не применить
    assert client.post(f"/api/proposals/{pid}/accept", json={}).status_code == 400


def test_refs_and_all_or_nothing(client):
    init(client)
    res = call(client, "propose_changes", title="Новая задача с шагами", changes=[
        {"tool": "create_task", "args": {"title": "Оплатить VPS"}},
        {"tool": "add_checklist_item", "args": {"task_id": "$0", "text": "Найти счёт"}},
    ])
    pid = res["_data"]["proposal_id"]
    r = client.post(f"/api/proposals/{pid}/accept", json={})
    assert r.status_code == 200, r.text
    created = next(t for t in client.get("/api/tasks").json() if t["title"] == "Оплатить VPS")
    assert items(client, created["id"]) == ["Найти счёт"]

    # второй пункт падает — первый тоже не применяется, ошибка видна в карточке
    res = call(client, "propose_changes", title="Сломанное", changes=[
        {"tool": "create_task", "args": {"title": "Не должна появиться"}},
        {"tool": "check_item", "args": {"item_id": 999999}},
    ])
    pid = res["_data"]["proposal_id"]
    r = client.post(f"/api/proposals/{pid}/accept", json={})
    assert r.status_code == 404 or r.status_code == 400
    assert not any(t["title"] == "Не должна появиться" for t in client.get("/api/tasks").json())
    p = next(x for x in client.get("/api/proposals").json() if x["id"] == pid)
    assert p["state"] == "pending" and "Пункт" in p["error"]
    # «Не надо»
    assert client.post(f"/api/proposals/{pid}/reject").json()["state"] == "rejected"
    assert client.post(f"/api/proposals/{pid}/reject").status_code == 400


def test_bad_proposals_refused(client):
    init(client)
    for changes in ([], [{"tool": "delete_everything", "args": {}}], [{"tool": "add_checklist_item", "args": {"task_id": "$1"}}],
                    "строка"):
        res = call(client, "propose_changes", title="x", changes=changes) if not isinstance(changes, str) else None
        if res is not None:
            assert res.get("isError"), changes
    # ссылка вперёд и неверные аргументы не применяются
    res = call(client, "propose_changes", title="Аргументы", changes=[{"tool": "create_task", "args": {"titel": "опечатка"}}])
    pid = res["_data"]["proposal_id"]
    r = client.post(f"/api/proposals/{pid}/accept", json={})
    assert r.status_code == 400 and "Неизвестное поле: titel" in r.json()["error"]


def test_skip_all_refused(client):
    t = task(client)
    init(client)
    res = call(client, "propose_changes", title="Один", task_id=t["id"],
               changes=[{"tool": "add_checklist_item", "args": {"task_id": t["id"], "text": "a"}}])
    pid = res["_data"]["proposal_id"]
    assert client.post(f"/api/proposals/{pid}/accept", json={"skip": [0]}).status_code == 400
