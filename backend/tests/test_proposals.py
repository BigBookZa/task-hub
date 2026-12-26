"""«Подтвердить»: предложение по MCP ничего не меняет; «Подтвердить» — одна группа журнала и одно «Откатить»;
«Изменить» убирает и правит пункты; ошибка не применяет ничего; ссылки $N; «Не надо»; новый тип и новый шаблон."""
import pytest
from test_core import mk_type
from test_mcp import call, init, rpc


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


WARM = {"tool": "create_type", "label": "Завести тип", "args": {
    "name": "Прогрев", "hint": "Не больше 10 действий в час", "checklist": ["Лента", {"text": "Лайки", "hermes_can": True}],
    "estimate_min": 30, "part": "day"}}
BATCH = {"tool": "create_template", "args": {"name": "Партия", "description": "от прокси до прогрева", "steps": [
    {"type": "прокси"}, {"title": "Подготовить {N} аккаунтов", "part": "morning", "days": 2, "short": "Аккаунты"},
    {"type": "Прогрев", "title": "Прогрев {N}", "days": 5, "wait": False}, "Постинг"]}}


def test_new_type_and_template(client):
    """Гермес собирает шаблон со слов: внутри видно шаги, тип шага — по названию или из этого же предложения."""
    init(client)
    proxy = mk_type(client, "Прокси", default_title="Проверить прокси", checklist=[])
    tools = {x["name"] for x in rpc(client, "tools/list").json()["result"]["tools"]}
    assert not {"create_type", "create_template"} & tools  # напрямую нельзя, только предложением
    res = call(client, "propose_changes", title="Шаблон «Партия»", changes=[WARM, BATCH])
    assert not res.get("isError"), res
    assert client.get("/api/templates").json() == [] and len(client.get("/api/types").json()) == 1
    p = client.get("/api/proposals").json()[0]
    assert [(c["label"], c["editable"]) for c in p["changes"]] == [("Прогрев", "name"), ("Партия", "name")]
    assert p["changes"][0]["inside"] == "Тип задачи\nПодсказка: Не больше 10 действий в час\nЧек-лист: Лента; Лайки"
    assert p["changes"][1]["inside"] == ("Шаблон цепочки\n1. Проверить прокси — день 0, утро\n"
                                         "2. Подготовить {N} аккаунтов — день 0–1, утро\n"
                                         "3. Прогрев {N} — день 1–5, день\n4. Постинг — день 5")

    # тип в «Изменить» назвали иначе — шаг всё равно его; тип «Прокси» за это время переименовали — тоже
    client.patch(f"/api/types/{proxy['id']}", json={"name": "Прокси 4G"})
    r = client.post(f"/api/proposals/{p['id']}/accept", json={"edits": {"0": "Прогрев аккаунтов"}})
    assert r.status_code == 200, r.text
    types = {t["name"]: t for t in client.get("/api/types").json()}
    assert set(types) == {"Прокси 4G", "Прогрев аккаунтов"}
    warm = types["Прогрев аккаунтов"]
    assert [(i["text"], i["hermes_can"]) for i in warm["checklist"]] == [("Лента", False), ("Лайки", True)]
    assert (warm["hint"], warm["estimate_min"], warm["part"]) == ("Не больше 10 действий в час", 30, "day")
    tpl = client.get("/api/templates").json()[0]
    assert (tpl["name"], tpl["description"]) == ("Партия", "от прокси до прогрева")
    assert [(s["title"], s["type"], s["day_offset"], s["duration_days"], s["link_hard"]) for s in tpl["steps"]] == [
        ("Проверить прокси", "Прокси 4G", 0, 1, True), ("Подготовить {N} аккаунтов", None, 0, 2, False),
        ("Прогрев {N}", "Прогрев аккаунтов", 1, 5, True), ("Постинг", None, 5, 1, True)]
    assert tpl["steps"][1]["short"] == "Аккаунты"
    # одно «Откатить» убирает и шаблон, и тип
    assert client.post(f"/api/journal/{r.json()['group_id']}/undo", json={}).status_code == 200
    assert client.get("/api/templates").json() == [] and [t["name"] for t in client.get("/api/types").json()] == ["Прокси 4G"]


def test_template_needs_its_type(client):
    init(client)
    mk_type(client, "Прокси")
    pid = call(client, "propose_changes", title="x", changes=[WARM, BATCH])["_data"]["proposal_id"]
    r = client.post(f"/api/proposals/{pid}/accept", json={"skip": [0]})
    assert r.status_code == 400 and "Пункт 0 пропущен" in r.json()["error"]
    assert client.get("/api/templates").json() == []


@pytest.mark.parametrize("args, err", [
    ({"steps": ["Шаг"]}, "Название не может быть пустым"),
    ({"name": "П"}, "steps — список шагов"),
    ({"name": "П", "steps": []}, "steps — список шагов"),
    ({"name": "П", "steps": [{"title": "А"}, 5]}, "Шаг 2: ждали объект"),
    ({"name": "П", "steps": [{"day": 1}]}, "Шаг 1: нужно название или тип"),
    ({"name": "П", "steps": [{"title": "А", "day": "завтра"}]}, "Шаг 1, day: нужно целое число"),
    ({"name": "П", "steps": [{"title": "А", "day": -1}]}, "Шаг 1, day: не меньше 0"),
    ({"name": "П", "steps": [{"title": "А", "days": 0}]}, "Шаг 1, days: не меньше 1"),
    ({"name": "П", "steps": [{"title": "А", "duration": 3}]}, "Шаг 1: нет поля duration"),
    ({"name": "П", "steps": [{"title": "А", "part": "ночь"}]}, "Часть дня"),
    ({"name": "П", "steps": [{"title": "А", "type": "Такого нет"}]}, "Нет типа задачи «Такого нет»"),
    ({"name": "П", "steps": [{"title": "А", "type": 77}]}, "Тип задачи не найден"),
    ({"name": "П", "steps": [{"title": "А", "type": "$0"}]}, "type=$0 — не раньший пункт create_type"),
])
def test_bad_template_is_told_at_once(client, args, err):
    """Ошибку в шагах слышит Гермес, пока собирает, а не пользователь после «Подтвердить»."""
    init(client)
    res = call(client, "propose_changes", title="x", changes=[{"tool": "create_template", "args": args}])
    assert res.get("isError") and err in res["content"][0]["text"], res
    assert client.get("/api/proposals").json() == []


def test_bad_type_is_told_at_once(client):
    init(client)
    for args, err in (({}, "Название"), ({"name": "Т", "checklist": [{"estimate_min": 5}]}, "checklist — список пунктов"),
                      ({"name": "Т", "part": "ночь"}, "Часть дня"), ({"name": "Т", "estimate_min": "час"}, "целое число")):
        res = call(client, "propose_changes", title="x", changes=[{"tool": "create_type", "args": args}])
        assert res.get("isError") and err in res["content"][0]["text"], res


def test_dollar_inside_values_stays_text(client):
    """«$5» в значении записи — деньги, а не ссылка на пункт."""
    init(client)
    rid = client.post("/api/registries", json={"name": "Прокси", "fields": [
        {"name": "Имя", "kind": "text"}, {"name": "Цена", "kind": "text"}]}).json()["id"]
    pid = call(client, "propose_changes", title="x", changes=[
        {"tool": "create_task", "args": {"title": "Купить"}},
        {"tool": "create_record", "args": {"registry": "Прокси", "values": {"Имя": "4G", "Цена": "$0"}}}])["_data"]["proposal_id"]
    assert client.post(f"/api/proposals/{pid}/accept", json={}).status_code == 200
    assert "$0" in client.get(f"/api/registries/{rid}/records").json()["rows"][0]["data"].values()


def test_skip_all_refused(client):
    t = task(client)
    init(client)
    res = call(client, "propose_changes", title="Один", task_id=t["id"],
               changes=[{"tool": "add_checklist_item", "args": {"task_id": t["id"], "text": "a"}}])
    pid = res["_data"]["proposal_id"]
    assert client.post(f"/api/proposals/{pid}/accept", json={"skip": [0]}).status_code == 400
