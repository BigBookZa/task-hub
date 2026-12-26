"""Справочник: статьи и версии, откат, ссылки, поиск, скриншоты, правки Гермеса, комментарии, MCP."""
from test_mcp import call, rpc

SIM = ("Регистрируем аккаунты партии днём.\n\n### Порядок\n\n1. Проверьте IP профиля.\n"
       "2. Возьмите номер в сервисе. **Если код не пришёл за 3 минуты, отмените номер: деньги вернутся.**\n"
       "3. Не больше 5 регистраций подряд.\n\n> **Стоп-сигнал**\n> Просят фото документа — остановиться.")


def art(client, title="Регистрация через SIM", body=SIM, **kw):
    r = client.post("/api/kb/articles", json={"title": title, "body": body, "section": "Конвейер", **kw})
    assert r.status_code == 200, r.text
    return r.json()


def last_group(client):
    return client.get("/api/journal").json()[0]["group_id"]


def undo(client, group):
    r = client.post(f"/api/journal/{group}/undo", json={})
    assert r.status_code == 200, r.text


def test_versions_note_and_revert(client):
    a = art(client)
    assert a["version"] == 1 and a["kind"] == "guide" and a["section"] == "Конвейер"
    assert a["versions"][0]["note"] == "первая версия" and a["versions"][0]["who"] == "вы"
    r = client.patch(f"/api/kb/articles/{a['id']}", json={"body": SIM.replace("3 минуты", "5 минут"),
                                                          "note": "код ждём 5 минут"}).json()
    assert r["version"] == 2 and r["last"]["note"] == "код ждём 5 минут" and "5 минут" in r["body"]
    # раздел без текста — без новой версии
    r = client.patch(f"/api/kb/articles/{a['id']}", json={"section": "Инфраструктура"}).json()
    assert r["version"] == 2 and r["section"] == "Инфраструктура"
    bad = client.patch(f"/api/kb/articles/{a['id']}", json={"body": r["body"]})
    assert bad.status_code == 400 and "Нечего сохранять" in bad.json()["error"]
    # пустая подпись — «правка»
    r = client.patch(f"/api/kb/articles/{a['id']}", json={"body": r["body"] + "\n\nЕщё строка."}).json()
    assert r["version"] == 3 and r["last"]["note"] == "правка"
    r = client.post(f"/api/kb/articles/{a['id']}/revert", json={"version": 1}).json()
    assert r["version"] == 4 and r["body"] == SIM and r["last"]["note"] == "вернул v1"
    vs = client.get(f"/api/kb/articles/{a['id']}/versions").json()
    assert [v["version"] for v in vs] == [4, 3, 2, 1] and vs[-1]["body"] == SIM
    assert client.post(f"/api/kb/articles/{a['id']}/revert", json={"version": 4}).status_code == 400
    assert client.post("/api/kb/articles", json={"title": "  "}).status_code == 400
    assert client.post("/api/kb/articles", json={"title": "x", "kind": "faq"}).status_code == 400
    assert client.post("/api/kb/articles", json={"title": "x", "colour": 1}).status_code == 400


def test_undo_save_and_delete_returns_links(client, today):
    a = art(client)
    client.patch(f"/api/kb/articles/{a['id']}", json={"body": SIM + "\nновое"})
    undo(client, last_group(client))
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["version"] == 1 and r["body"] == SIM and len(r["versions"]) == 1

    t = client.post("/api/tasks", json={"title": "Зарегистрировать 20 аккаунтов", "day": today.isoformat()}).json()
    tt = client.post("/api/types", json={"name": "Регистрация"}).json()
    client.post(f"/api/kb/articles/{a['id']}/links", json={"target": "task", "target_id": t["id"]})
    client.patch(f"/api/types/{tt['id']}", json={"article_id": a["id"]})
    client.post(f"/api/kb/articles/{a['id']}/comments", json={"text": "Вечером SMS тормозит"})
    used = client.get(f"/api/kb/articles/{a['id']}").json()["used_in"]
    assert {u["target"] for u in used} == {"task", "type"}

    assert client.delete(f"/api/kb/articles/{a['id']}").status_code == 200
    assert client.get(f"/api/kb/articles/{a['id']}").status_code == 404
    assert client.get(f"/api/tasks/{t['id']}").json()["articles"] == []
    assert client.get(f"/api/types/{tt['id']}").json()["article"] is None
    undo(client, last_group(client))
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["title"] == "Регистрация через SIM" and len(r["comments"]) == 1 and len(r["versions"]) == 1
    assert {u["target"] for u in r["used_in"]} == {"task", "type"}
    assert client.get(f"/api/types/{tt['id']}").json()["article"]["id"] == a["id"]


def test_search_case_yo_and_title_first(client):
    art(client, "Ёлка в профиле", "Ничего особенного.")
    art(client, "Прогрев", "Каждый день ставим ЁЛКА-фильтр и листаем ленту.")
    art(client, "Постинг", "Про другое.", kind="quick")
    res = client.get("/api/kb/search", params={"q": "елка"}).json()
    assert [r["title"] for r in res] == ["Ёлка в профиле", "Прогрев"]
    assert res[1]["snippet"]["hit"] == "ЁЛКА" and res[0]["in_title"] and not res[1]["in_title"]
    assert client.get("/api/kb/search", params={"q": "ЛЕНТУ"}).json()[0]["title"] == "Прогрев"
    assert client.get("/api/kb/search", params={"q": "другое", "kind": "guide"}).json() == []
    assert client.get("/api/kb/search", params={"q": "другое", "kind": "quick"}).json()[0]["title"] == "Постинг"
    lst = client.get("/api/kb").json()
    assert len(lst["guide"]) == 2 and len(lst["quick"]) == 1 and lst["sections"] == [{"name": "Конвейер", "count": 3}]


def test_task_articles_from_step_type_and_own(client, today):
    by_type = art(client, "Регистрация: общее")
    by_step = art(client, "Регистрация через SIM")
    own = art(client, "Особый случай")
    tt = client.post("/api/types", json={"name": "Регистрация", "default_title": "Зарегистрировать {N}"}).json()
    client.patch(f"/api/types/{tt['id']}", json={"article_id": by_type["id"]})
    tpl = client.post("/api/templates", json={"name": "Партия", "steps": [
        {"title": "Прокси"}, {"type_id": tt["id"], "article_id": by_step["id"]}]}).json()
    assert tpl["steps"][1]["article"]["title"] == "Регистрация через SIM"
    ch = client.post(f"/api/templates/{tpl['id']}/run", json={"start": today.isoformat(), "name": "П-01", "n": 20}).json()
    tid = ch["steps"][1]["id"]
    client.post(f"/api/kb/articles/{own['id']}/links", json={"target": "task", "target_id": tid})
    got = client.get(f"/api/tasks/{tid}").json()["articles"]
    assert [(x["title"], x["via"]) for x in got] == [("Особый случай", "own"), ("Регистрация через SIM", "step"),
                                                    ("Регистрация: общее", "type")]
    assert client.get(f"/api/tasks/{ch['steps'][0]['id']}").json()["articles"] == []
    used = client.get(f"/api/kb/articles/{by_step['id']}").json()
    assert used["used_in"][0]["label"] == "шаблон «Партия» · шаг 2" and used["step"] == "к шагу 2"
    # шаблон пересохранили — статья шага на месте
    steps = [{k: s[k] for k in ("type_id", "title", "article_id")} for s in tpl["steps"]]
    tpl2 = client.put(f"/api/templates/{tpl['id']}", json={"steps": steps}).json()
    assert tpl2["steps"][1]["article_id"] == by_step["id"]
    # реестр
    reg = client.post("/api/registries", json={"name": "Аккаунты", "fields": [{"name": "Логин", "kind": "text"}]}).json()
    client.post(f"/api/kb/articles/{own['id']}/links", json={"target": "registry", "target_id": reg["id"]})
    assert client.get(f"/api/registries/{reg['id']}").json()["articles"][0]["title"] == "Особый случай"
    client.post(f"/api/kb/articles/{own['id']}/unlink", json={"target": "registry", "target_id": reg["id"]})
    assert client.get(f"/api/registries/{reg['id']}").json()["articles"] == []
    bad = client.post(f"/api/kb/articles/{own['id']}/links", json={"target": "goal", "target_id": 1})
    assert bad.status_code == 400


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def test_upload_screenshot(client):
    r = client.post("/api/kb/files", content=PNG, headers={"X-File-Name": "ip%20check.png"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["path"].startswith("files/") and d["path"].endswith("-ip-check.png") and d["size"] == len(PNG)
    got = client.get("/" + d["path"])
    assert got.status_code == 200 and got.content == PNG
    webp = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 16
    assert client.post("/api/kb/files", content=webp).json()["kind"] == "webp"
    bad = client.post("/api/kb/files", content=b"<svg></svg>")
    assert bad.status_code == 400 and "картинки" in bad.json()["error"]
    big = client.post("/api/kb/files", content=PNG + b"\x00" * (10 * 1024 * 1024))
    assert big.status_code == 413
    assert client.get("/files/..%2Fdata.sqlite3").status_code == 404


def test_hermes_proposes_edit_and_accept(client):
    a = art(client)
    res = call(client, "propose_article_edit", article_id=a["id"], why="В П-06 9 кодов из 38 пришли на 4-й минуте",
               edits=[{"find": "за 3 минуты", "replace": "за 5 минут"}], note="код ждём 5 минут")["_data"]
    assert res["applied"] is False
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["body"] == SIM and len(r["proposals"]) == 1
    ch = r["proposals"][0]["changes"][0]
    assert ch["diff"] == [{"before": "Если код не пришёл за ", "del": "3 минуты", "ins": "5 минут",
                           "after": ", отмените номер: деньги вернутся."}]
    assert ch["why"].startswith("В П-06") and ch["tool"] == "update_article"
    assert client.get("/api/counts").json()["kb_pending"] == 1
    assert client.get("/api/kb").json()["pending"] == 1
    p = client.post(f"/api/proposals/{r['proposals'][0]['id']}/accept", json={}).json()
    assert p["state"] == "accepted" and p["outcome"] is None
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["version"] == 2 and "за 5 минут" in r["body"] and r["last"]["who"] == "Гермес, вы приняли"
    assert r["last"]["note"] == "код ждём 5 минут" and r["proposals"] == []

    # Гермес правит кусок, которого уже нет: карточка остаётся ждать с ошибкой
    res = call(client, "propose_article_edit", article_id=a["id"], why="тест", edits=[{"find": "Проверьте IP", "replace": "Сверьте IP"}])
    pid = res["_data"]["proposal_id"]
    client.patch(f"/api/kb/articles/{a['id']}", json={"body": r["body"].replace("Проверьте IP профиля", "IP профиля")})
    bad = client.post(f"/api/proposals/{pid}/accept", json={})
    assert bad.status_code == 400 and "уже изменили" in bad.json()["error"]
    left = client.get(f"/api/kb/articles/{a['id']}").json()["proposals"]
    assert left[0]["id"] == pid and "уже изменили" in left[0]["error"]
    # нет такого куска — отказ сразу
    miss = call(client, "propose_article_edit", article_id=a["id"], why="x", edits=[{"find": "нет такого", "replace": "y"}])
    assert miss["isError"]


def test_hermes_allow_mode_saves_version_with_undo(client):
    a = art(client)
    client.patch("/api/settings", json={"hermes_kb": "allow"})
    res = call(client, "propose_article_edit", article_id=a["id"], why="опыт П-06",
               edits=[{"find": "3 минуты", "replace": "5 минут"}])["_data"]
    assert res == {"applied": True, "version": 2, "article_id": a["id"]}
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["last"]["who"] == "Гермес" and r["last"]["note"] == "опыт П-06" and r["proposals"] == []
    j = client.get("/api/journal").json()[0]
    assert j["actor"] == "hermes" and j["source"] == "mcp"
    undo(client, j["group_id"])
    r = client.get(f"/api/kb/articles/{a['id']}").json()
    assert r["version"] == 1 and r["body"] == SIM


def test_your_edit_closes_hermes_card(client):
    a = art(client)
    p1 = call(client, "propose_article_edit", article_id=a["id"], why="опыт",
              edits=[{"find": "за 3 минуты", "replace": "за 5 минут"}])["_data"]["proposal_id"]
    r = client.patch(f"/api/kb/articles/{a['id']}", json={"body": SIM.replace("за 3 минуты", "за 5 минут")}).json()
    assert r["proposals"] == []
    done = [p for p in client.get("/api/proposals", params={"state": ""}).json() if p["id"] == p1][0]
    assert done["state"] == "accepted" and done["outcome"] == "учтено в версии 2"
    # «Изменить»: текст с его заменой в редакторе, сохранение закрывает карточку
    p2 = call(client, "propose_article_edit", article_id=a["id"], why="короче",
              edits=[{"find": "Не больше 5 регистраций подряд.", "replace": "Не больше 5 подряд, пауза 10 минут."}])["_data"]["proposal_id"]
    pb = client.get(f"/api/kb/proposals/{p2}/body").json()
    assert "пауза 10 минут" in pb["body"] and pb["note"] == "короче"
    r = client.patch(f"/api/kb/articles/{a['id']}", json={"body": pb["body"].replace("пауза 10 минут", "пауза 15 минут"),
                                                          "proposal_id": p2}).json()
    assert r["version"] == 3 and r["proposals"] == []
    done = [p for p in client.get("/api/proposals", params={"state": ""}).json() if p["id"] == p2][0]
    assert done["outcome"] == "учтено в версии 3 вашей правкой"
    again = client.patch(f"/api/kb/articles/{a['id']}", json={"body": "x", "proposal_id": p2})
    assert again.status_code == 400


def test_comments_from_task_and_feed(client, today):
    a = art(client)
    t = client.post("/api/tasks", json={"title": "Зарегистрировать 18 аккаунтов", "day": today.isoformat()}).json()
    t = client.post(f"/api/tasks/{t['id']}/comments", json={"text": "На П-06 SMS тормозил вечером"}).json()
    r = client.post(f"/api/kb/articles/{a['id']}/comments", json={"comment_id": t["comments"][0]["id"]}).json()
    c = r["comments"][0]
    assert c["text"] == "На П-06 SMS тормозил вечером" and c["task_title"] == "Зарегистрировать 18 аккаунтов"
    call(client, "comment_article", article_id=a["id"], text="Утром коды приходят быстрее", task_id=t["id"])
    feed = client.get("/api/kb/comments").json()
    assert [(f["author"], f["article"]) for f in feed] == [("hermes", "Регистрация через SIM"), ("me", "Регистрация через SIM")]
    assert client.get("/api/kb").json()["comments"] == 2
    assert client.post(f"/api/kb/articles/{a['id']}/comments", json={"text": " "}).status_code == 400
    client.delete(f"/api/kb/comments/{feed[0]['id']}")
    assert len(client.get("/api/kb/comments").json()) == 1


def test_mcp_kb_tools(client, today):
    tools = {t["name"] for t in rpc(client, "tools/list").json()["result"]["tools"]}
    assert {"search_articles", "get_article", "propose_article_edit", "comment_article"} <= tools
    a = art(client)
    found = call(client, "search_articles", q="ДЕНЬГИ вернутся")["_data"]
    assert found["found"] == 1 and "деньги вернутся" in found["articles"][0]["snippet"]
    got = call(client, "get_article", article="регистрация через sim")["_data"]
    assert got["id"] == a["id"] and got["body"] == SIM
    t = client.post("/api/tasks", json={"title": "Регистрация", "day": today.isoformat()}).json()
    client.post(f"/api/kb/articles/{a['id']}/links", json={"target": "task", "target_id": t["id"]})
    assert call(client, "get_task", task_id=t["id"])["_data"]["articles"][0]["title"] == "Регистрация через SIM"
    # новая статья и привязка — через «Подтвердить»
    res = call(client, "propose_changes", title="Инструкция по прогреву", changes=[
        {"tool": "create_article", "args": {"title": "Прогрев: 5 дней", "section": "Конвейер", "body": "1. Вход."}},
        {"tool": "link_article", "args": {"article_id": "$0", "target": "task", "target_id": t["id"]}}])["_data"]
    assert client.get("/api/kb/search", params={"q": "прогрев"}).json() == []
    client.post(f"/api/proposals/{res['proposal_id']}/accept", json={})
    new = client.get("/api/kb/search", params={"q": "прогрев"}).json()[0]
    assert new["last"]["who"] == "Гермес, вы приняли"
    assert len(client.get(f"/api/tasks/{t['id']}").json()["articles"]) == 2


def test_delete_article_rejects_pending_cards(client):
    a = art(client)
    pid = call(client, "propose_article_edit", article_id=a["id"], why="x",
               edits=[{"find": "3 минуты", "replace": "5 минут"}])["_data"]["proposal_id"]
    client.delete(f"/api/kb/articles/{a['id']}")
    p = [p for p in client.get("/api/proposals", params={"state": ""}).json() if p["id"] == pid][0]
    assert p["state"] == "rejected" and p["error"] == "статья удалена"
    assert client.get("/api/counts").json()["kb_pending"] == 0


def test_reorder_and_sections(client):
    a, b = art(client, "Первая"), art(client, "Вторая")
    lst = client.get("/api/kb").json()["guide"]
    assert [x["title"] for x in lst] == ["Первая", "Вторая"]
    client.post("/api/kb/reorder", json={"ids": [b["id"], a["id"]]})
    assert [x["title"] for x in client.get("/api/kb").json()["guide"]] == ["Вторая", "Первая"]
    art(client, "Без раздела статья", section="")
    names = [x["title"] for x in client.get("/api/kb").json()["guide"]]
    assert names[-1] == "Без раздела статья"


def test_quick_lead_in_list(client):
    """У экспресс-справки в списке — начало ответа без разметки и картинок; у инструкции его нет."""
    art(client, "Код SMS не пришёл", "![Скриншот](files/a.png)\n**Ждите 5 минут**, потом отмените номер в [[Сервис SMS]]:\n\n1. деньги вернутся;\n2. два номера подряд без кода — смените сервис.", kind="quick")
    art(client, "Пустая", "", kind="quick")
    art(client)
    kb = client.get("/api/kb").json()
    lead = {a["title"]: a["lead"] for a in kb["quick"]}
    assert lead["Код SMS не пришёл"] == "Ждите 5 минут, потом отмените номер в Сервис SMS: деньги вернутся; два номера подряд без…"
    assert len(lead["Код SMS не пришёл"]) <= 91 and lead["Пустая"] == ""
    assert "lead" not in kb["guide"][0]
