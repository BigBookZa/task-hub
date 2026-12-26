"""Свои реестры: поля и значения, история и откат, «Оплачено» и напоминания, импорт, фильтры, сводка, обратные ссылки,
API для скриптов, MCP, «Что сделано» → Гермес, скорость на 10 000 записей."""
import json
import time
from datetime import date, timedelta

from conftest import TOKEN
from test_mcp import call, init, rpc

from taskhub import registries as R
from taskhub.models import Change, Notice, Record, Task, utcnow

AUTH = {"authorization": f"Bearer {TOKEN}"}


def mk(client, name, fields):
    r = client.post("/api/registries", json={"name": name, "fields": fields})
    assert r.status_code == 200, r.text
    return r.json()


def fid(reg, name):
    return next(f["id"] for f in reg["fields"] if f["name"] == name)


def add(client, rid, **values):
    r = client.post(f"/api/registries/{rid}/records", json={"values": values})
    assert r.status_code == 200, r.text
    return r.json()


def patch(client, rec_id, **values):
    return client.patch(f"/api/records/{rec_id}", json={"values": values})


def last_group(client):
    return client.get("/api/journal").json()[0]


def undo(client, group_id, force=False):
    return client.post(f"/api/journal/{group_id}/undo", json={"force": force})


def payments(client, remind=3, repeat="month", date_=None, amount=1290, name="VPS"):
    reg = mk(client, "Оплаты", [{"name": "Сервис", "kind": "text", "unique": True},
                                {"name": "Сумма", "kind": "money"},
                                {"name": "Следующий платёж", "kind": "reminder",
                                 "opts": {"remind": remind, "repeat": repeat}}])
    rec = add(client, reg["id"], **{"Сервис": name, "Сумма": amount,
                                    "Следующий платёж": {"date": date_, "repeat": repeat, "remind": remind}})
    return reg, rec


# ---------- поля и значения ----------

def test_all_kinds_and_value_checks(client, today):
    chain = client.post("/api/chains", json={"name": "П-07", "task_ids": [
        client.post("/api/tasks", json={"title": "шаг"}).json()["id"]]})
    assert chain.status_code == 200, chain.text
    target = mk(client, "Прокси", [{"name": "Имя", "kind": "text"}])
    add(client, target["id"], **{"Имя": "mp-ru-120"})
    reg = mk(client, "Всё", [
        {"name": "Текст", "kind": "text"}, {"name": "Число", "kind": "number"}, {"name": "Деньги", "kind": "money"},
        {"name": "Дата", "kind": "date"}, {"name": "Платёж", "kind": "reminder", "opts": {"remind": 3, "repeat": "year"}},
        {"name": "Статус", "kind": "status", "opts": {"values": ["готов", {"v": "бан", "c": "red"}]}},
        {"name": "Флажок", "kind": "flag"}, {"name": "Сайт", "kind": "url"},
        {"name": "Прокси", "kind": "ref", "opts": {"registry_id": target["id"]}},
        {"name": "Партия", "kind": "tasklink"}])
    assert [f["kind"] for f in reg["fields"]] == list(R.FIELD_KINDS)
    st = next(f for f in reg["fields"] if f["name"] == "Статус")
    assert st["opts"]["values"][1] == {"v": "бан", "c": "red"} and st["opts"]["values"][0]["c"] in R.COLORS
    rec = add(client, reg["id"], **{"Текст": " acc-0707 ", "Число": "1,5", "Деньги": "1 290 ₽", "Дата": "24.12.2026",
                                    "Платёж": "05.01.2027", "Статус": "ГОТОВ", "Флажок": "да", "Сайт": "example.com",
                                    "Прокси": "mp-ru-120", "Партия": "П-07"})
    d = {f["name"]: rec["data"].get(str(f["id"])) for f in reg["fields"]}
    assert d["Текст"] == "acc-0707" and d["Число"] == 1.5 and d["Деньги"] == 1290 and d["Дата"] == "2026-12-24"
    assert d["Платёж"] == {"date": "2027-01-05", "repeat": "year", "remind": 3, "task": True}
    assert d["Статус"] == "готов" and d["Флажок"] is True and d["Сайт"] == "https://example.com"
    assert rec["titles"][f"r{d['Прокси']}"] == "mp-ru-120" and d["Партия"] == {"chain": chain.json()["id"]}
    for name, bad, words in (("Число", "много", "ожидается число"), ("Дата", "32.13.2026", "ожидается дата"),
                             ("Статус", "пропал", "Можно: готов, бан"), ("Прокси", "rs-de-000", "нет записи"),
                             ("Флажок", "может быть", "да или нет"), ("Партия", "П-99", "Нет цепочки"),
                             ("Сайт", "a1@mail.example", "ожидается ссылка"), ("Сайт", "просто текст", "ожидается ссылка")):
        r = patch(client, rec["id"], **{name: bad})
        assert r.status_code == 400 and words in r.json()["error"], (name, r.text)
    # пустая строка очищает
    assert str(fid(reg, "Сайт")) not in patch(client, rec["id"], **{"Сайт": ""}).json()["data"]


def test_secret_warning_and_unique(client):
    reg = mk(client, "Аккаунты", [{"name": "Логин", "kind": "text", "unique": True}])
    f = client.post(f"/api/registries/{reg['id']}/fields", json={"name": "Пароль от почты", "kind": "text"}).json()
    assert "секрет" in f["warning"]
    for name in ("API key", "Токен бота", "Ключ"):
        assert R.secret_warning(name), name
    assert client.get(f"/api/registries/{reg['id']}").json()["fields"][0]["warning"] is None
    add(client, reg["id"], **{"Логин": "acc-0701"})
    r = client.post(f"/api/registries/{reg['id']}/records", json={"values": {"Логин": "ACC-0701"}})
    assert r.status_code == 400 and "уже есть" in r.json()["error"]
    # уникальность включается только на поле без повторов
    plain = client.post(f"/api/registries/{reg['id']}/fields", json={"name": "Почта"}).json()
    add(client, reg["id"], **{"Логин": "a", "Почта": "x@m"})
    add(client, reg["id"], **{"Логин": "b", "Почта": "x@m"})
    r = client.patch(f"/api/fields/{plain['id']}", json={"unique": True})
    assert r.status_code == 400


# ---------- история и откат ----------

def test_record_history_and_undo_by_key(client):
    reg = mk(client, "Аккаунты", [{"name": "Логин"}, {"name": "Почта"}, {"name": "Статус", "kind": "status",
                                                                       "opts": {"values": ["готов", "бан"]}}])
    rec = add(client, reg["id"], **{"Логин": "acc-1", "Статус": "готов"})
    patch(client, rec["id"], **{"Статус": "бан"})
    g_status = last_group(client)
    assert "бан" in g_status["summary"]
    patch(client, rec["id"], **{"Почта": "a@m"})
    # откат статуса не трогает почту, поменянную позже, и не спрашивает о конфликте
    assert undo(client, g_status["group_id"]).status_code == 200
    data = client.get(f"/api/records/{rec['id']}").json()["data"]
    assert data[str(fid(reg, "Статус"))] == "готов" and data[str(fid(reg, "Почта"))] == "a@m"
    # тот же ключ поменяли после — конфликт, потом с force
    patch(client, rec["id"], **{"Почта": "b@m"})
    g1 = last_group(client)["group_id"]
    patch(client, rec["id"], **{"Почта": "c@m"})
    r = undo(client, g1)
    assert r.status_code == 409 and "будет заменено" in json.dumps(r.json(), ensure_ascii=False)
    assert undo(client, g1, force=True).status_code == 200
    card = client.get(f"/api/records/{rec['id']}").json()
    assert card["data"][str(fid(reg, "Почта"))] == "a@m"
    assert len(card["history"]) >= 5 and card["registry"]["name"] == "Аккаунты"


def test_delete_field_and_registry_undo(client):
    reg = mk(client, "Аккаунты", [{"name": "Логин"}, {"name": "Почта"}])
    rec = add(client, reg["id"], **{"Логин": "acc-1", "Почта": "a@m"})
    assert client.delete(f"/api/fields/{fid(reg, 'Почта')}").status_code == 200
    assert str(fid(reg, "Почта")) not in client.get(f"/api/records/{rec['id']}").json()["data"]
    assert undo(client, last_group(client)["group_id"]).status_code == 200
    assert client.get(f"/api/records/{rec['id']}").json()["data"][str(fid(reg, "Почта"))] == "a@m"
    assert client.delete(f"/api/registries/{reg['id']}").status_code == 200
    assert client.get("/api/counts").json()["registries"] == []
    assert undo(client, last_group(client)["group_id"]).status_code == 200
    back = client.get(f"/api/registries/{reg['id']}").json()
    assert back["count"] == 1 and len(back["fields"]) == 2


def test_kind_change_only_compatible_with_preview(client):
    reg = mk(client, "Р", [{"name": "Имя"}, {"name": "Цена", "kind": "number"}, {"name": "Срок", "kind": "date"}])
    for k in range(31):
        add(client, reg["id"], **{"Имя": f"v{k}", "Цена": k, "Срок": "2026-12-24"})
    name, price, due = fid(reg, "Имя"), fid(reg, "Цена"), fid(reg, "Срок")
    pv = client.get(f"/api/fields/{name}/kind-preview", params={"kind": "status"}).json()
    assert pv["ok"] == 30 and pv["bad"] == 1  # в списке не больше 30 значений
    # «v0» — не ссылка: текст → URL честно считает, что не превратится
    pv = client.get(f"/api/fields/{name}/kind-preview", params={"kind": "url"}).json()
    assert pv["ok"] == 0 and pv["bad"] == 31
    r = client.get(f"/api/fields/{name}/kind-preview", params={"kind": "number"})
    assert r.status_code == 400 and "нельзя превратить" in r.json()["error"]
    assert client.patch(f"/api/fields/{price}", json={"kind": "flag"}).status_code == 400
    assert client.patch(f"/api/fields/{price}", json={"kind": "money"}).json()["kind"] == "money"
    f = client.patch(f"/api/fields/{due}", json={"kind": "reminder"}).json()
    assert f["kind"] == "reminder" and f["opts"]["repeat"] == "month"
    rows = client.get(f"/api/registries/{reg['id']}/records").json()["rows"]
    assert rows[0]["data"][str(due)]["date"] == "2026-12-24"
    client.patch(f"/api/fields/{name}", json={"kind": "status"})
    rows = client.get(f"/api/registries/{reg['id']}/records").json()["rows"]
    assert sum(1 for x in rows if str(name) not in x["data"]) == 1
    assert undo(client, last_group(client)["group_id"]).status_code == 200
    rows = client.get(f"/api/registries/{reg['id']}/records").json()["rows"]
    assert all(str(name) in x["data"] for x in rows)


# ---------- «Оплачено» ----------

def test_next_date_periods():
    assert R.next_date(date(2027, 1, 31), "month") == date(2027, 2, 28)
    assert R.next_date(date(2028, 1, 31), "month") == date(2028, 2, 29)
    assert R.next_date(date(2026, 12, 24), "week") == date(2026, 12, 31)
    assert R.next_date(date(2026, 11, 30), "quarter") == date(2027, 2, 28)
    assert R.next_date(date(2028, 2, 29), "year") == date(2029, 2, 28)
    assert R.next_date(date(2026, 12, 24), "none") is None
    assert R.add_months(date(2026, 1, 15), -2) == date(2025, 11, 15)


def test_mark_paid_shifts_date_and_writes_history(client):
    reg, rec = payments(client, date_="2027-01-31")
    rem = str(fid(reg, "Следующий платёж"))
    out = client.post(f"/api/records/{rec['id']}/paid").json()
    assert out["data"][rem]["date"] == "2027-02-28"
    g = last_group(client)
    assert g["summary"].startswith("Оплачено: «VPS» — 1\u00a0290\u00a0₽, следующий 28.02")
    assert out["payments"][0]["amount"] == "1\u00a0290\u00a0₽" and out["payments"][0]["for"] == "2027-01-31"
    assert undo(client, g["group_id"]).status_code == 200
    card = client.get(f"/api/records/{rec['id']}").json()
    assert card["data"][rem]["date"] == "2027-01-31" and card["payments"] == []
    # без повтора — дата очищается
    patch(client, rec["id"], **{"Следующий платёж": {"repeat": "none"}})
    assert client.post(f"/api/records/{rec['id']}/paid").json()["data"][rem]["date"] is None


def test_payments_log_of_registry(client, db):
    reg, vps = payments(client, date_="2027-01-31")
    url = f"/api/registries/{reg['id']}/payments"
    assert client.get(url).json() == {"items": [], "more": False}
    sms = add(client, reg["id"], **{"Сервис": "SMS", "Сумма": "1500,5", "Следующий платёж": {"date": None, "repeat": "none"}})
    client.post(f"/api/records/{vps['id']}/paid")
    patch(client, vps["id"], **{"Сумма": 1490})  # подорожало после оплаты — в истории прежняя сумма
    db.get(Record, sms["id"]).updated_at = utcnow() - timedelta(minutes=1)
    db.commit()
    client.post(f"/api/records/{sms['id']}/paid")  # без даты и повтора: сдвигать нечего, оплата всё равно в истории
    log = client.get(url).json()["items"]
    assert [(x["title"], x["sum"], x["record_id"]) for x in log] == [("SMS", 1500.5, sms["id"]), ("VPS", 1290, vps["id"])]
    assert log[1]["amount"] == "1\u00a0290\u00a0₽" and log[1]["actor"] == "me"
    # откатили — из истории ушло; удалили сервис — потраченное осталось, но без ссылки на запись
    assert undo(client, last_group(client)["group_id"]).status_code == 200
    client.post("/api/records/delete", json={"ids": [vps["id"]]})
    log = client.get(url).json()["items"]
    assert [(x["title"], x["record_id"]) for x in log] == [("VPS", None)]
    # чужой реестр: в нём оплат нет
    assert client.get(f"/api/registries/{mk(client, 'Прочее', [{'name': 'Имя', 'kind': 'text'}])['id']}/payments").json()["items"] == []


def test_summary_of_payments(client, today):
    reg, _ = payments(client, date_=(today + timedelta(days=2)).isoformat())
    add(client, reg["id"], **{"Сервис": "Прокси", "Сумма": 3490,
                              "Следующий платёж": {"date": (today + timedelta(days=6)).isoformat()}})
    add(client, reg["id"], **{"Сервис": "Антидетект", "Сумма": 12000,
                              "Следующий платёж": {"date": (today + timedelta(days=40)).isoformat(), "repeat": "year"}})
    s = client.get(f"/api/registries/{reg['id']}").json()["summary"]
    assert s["kind"] == "pay" and s["month"] == 1290 + 3490 + 1000
    assert s["next"]["title"] == "VPS" and s["next"]["days"] == 2 and s["next"]["amount"] == 1290
    assert s["week"] == {"count": 2, "amount": 4780}


# ---------- напоминания ----------

def test_digest_line_within_remind_days(client, today):
    reg, rec = payments(client, remind=3, date_=(today + timedelta(days=2)).isoformat())
    text = client.get("/api/digest/morning").json()["text"]
    assert "Оплатить: VPS 1\u00a0290\u00a0₽ — " in text and "через 2 дня" in text
    patch(client, rec["id"], **{"Следующий платёж": {"date": (today + timedelta(days=5)).isoformat()}})
    assert "Оплатить" not in client.get("/api/digest/morning").json()["text"]
    patch(client, rec["id"], **{"Следующий платёж": {"date": (today - timedelta(days=1)).isoformat()}})
    assert "просрочено с" in client.get("/api/digest/morning").json()["text"]


def test_payment_day_notice_once_and_after_quiet_hours(client, db, today):
    client.patch("/api/settings", json={"quiet": ["00:00", "23:59"]})  # сейчас — тихие часы
    payments(client, date_=today.isoformat())
    assert R.tick(db)["notices"] == 1
    db.commit()
    assert R.tick(db)["notices"] == 0  # второй раз за тот же платёж — нет
    db.commit()
    ns = list(db.query(Notice).filter(Notice.kind == "payment"))
    assert len(ns) == 1 and "Сегодня платёж: «VPS» — 1\u00a0290\u00a0₽" in ns[0].text
    assert ns[0].due_at > utcnow()  # ждёт конца тихих часов
    # в журнале служебных отметок нет
    assert not db.query(Change).filter(Change.entity == "record", Change.op == "update").count()


def test_pay_task_once_and_done_means_paid(client, db, today):
    reg, rec = payments(client, date_=(today + timedelta(days=1)).isoformat())
    rem = str(fid(reg, "Следующий платёж"))
    assert R.tick(db)["tasks"] == 1
    db.commit()
    assert R.tick(db)["tasks"] == 0
    db.commit()
    t = db.query(Task).filter(Task.title.like("Оплатить%")).one()
    # «за 3 дня» (1.8.0): задача встаёт в «Мой день» сразу, когда до платежа 3 дня или меньше
    due = (today + timedelta(days=1)).isoformat()
    assert t.title == f"Оплатить «VPS» — 1\u00a0290\u00a0₽ до {R._ru_date(due)}" and t.day == today
    assert client.get(f"/api/records/{rec['id']}").json()["tasks"][0]["id"] == t.id
    assert client.post(f"/api/tasks/{t.id}/complete", json={}).status_code == 200
    card = client.get(f"/api/records/{rec['id']}").json()
    assert card["data"][rem]["date"] == R.add_months(today + timedelta(days=1), 1).isoformat()
    assert len(card["payments"]) == 1 and card["pay_task_id"] is None
    # «Откатить» у «Готово» возвращает и задачу, и дату
    assert undo(client, last_group(client)["group_id"]).status_code == 200
    card = client.get(f"/api/records/{rec['id']}").json()
    assert card["data"][rem]["date"] == (today + timedelta(days=1)).isoformat()
    assert client.get(f"/api/tasks/{t.id}").json()["state"] == "planned"


def test_paid_button_closes_pay_task(client, db, today):
    _, rec = payments(client, date_=today.isoformat())
    R.tick(db)
    db.commit()
    t = db.query(Task).filter(Task.title.like("Оплатить%")).one()
    client.post(f"/api/records/{rec['id']}/paid")
    assert client.get(f"/api/tasks/{t.id}").json()["state"] == "done"
    # флажок «задача в Мой день» выключен — задачи нет
    reg2 = mk(client, "Ещё", [{"name": "Сервис"}, {"name": "Когда", "kind": "reminder"}])
    add(client, reg2["id"], **{"Сервис": "SMS", "Когда": {"date": today.isoformat(), "task": False}})
    db.expire_all()
    assert R.tick(db)["tasks"] == 0


# ---------- импорт ----------

def test_import_csv_upsert_and_undo(client):
    reg = mk(client, "Аккаунты", [{"name": "Логин", "unique": True}, {"name": "Почта"},
                                  {"name": "Статус", "kind": "status", "opts": {"values": ["готов", "бан"]}}])
    text = "login;mail;Статус\nacc-1;a1@m;готов\nacc-2;a2@m;готов\nacc-3;a3@m;непонятно\n"
    pv = client.post(f"/api/registries/{reg['id']}/import/preview", json={"text": text}).json()
    assert pv["delimiter"] == "точка с запятой" and pv["header"] is True and pv["total"] == 3
    assert [c["field_id"] for c in pv["columns"]][2] == fid(reg, "Статус")
    mapping = {"0": fid(reg, "Логин"), "1": fid(reg, "Почта"), "2": fid(reg, "Статус")}
    out = client.post(f"/api/registries/{reg['id']}/import", json={"text": text, "header": True, "mapping": mapping,
                                                                   "source": "accounts.csv"}).json()
    assert (out["created"], out["updated"], out["skipped"]) == (2, 0, 1) and out["errors"][0]["line"] == 4
    g = last_group(client)
    assert g["summary"] == "Импорт accounts.csv в «Аккаунты»: 2 новых" and g["group_id"] == out["group_id"]
    again = "login;mail;Статус\nACC-1;a1@m;бан\nacc-4;a4@m;готов\n"
    out2 = client.post(f"/api/registries/{reg['id']}/import", json={"text": again, "header": True,
                                                                    "mapping": mapping}).json()
    assert (out2["created"], out2["updated"]) == (1, 1)
    assert client.get(f"/api/registries/{reg['id']}").json()["count"] == 3
    assert undo(client, out2["group_id"]).status_code == 200
    assert undo(client, out["group_id"]).status_code == 200
    assert client.get(f"/api/registries/{reg['id']}").json()["count"] == 0


def test_paste_list_one_line_one_record(client):
    reg = mk(client, "Прокси", [{"name": "Имя", "unique": True}])
    text = "mp-ru-120\nmp-ru-121\n\nmp-ru-122\n"
    pv = client.post(f"/api/registries/{reg['id']}/import/preview", json={"text": text}).json()
    assert pv["total"] == 3 and pv["header"] is False and pv["columns"][0]["field_id"] == fid(reg, "Имя")
    out = client.post(f"/api/registries/{reg['id']}/import", json={"text": text, "header": False,
                                                                   "mapping": {"0": fid(reg, "Имя")}}).json()
    assert out["created"] == 3
    # заголовки по-английски, как в чужих выгрузках: своё поле находится, незнакомая колонка остаётся без поля
    en = mk(client, "Кабинеты", [{"name": "Логин", "unique": True}, {"name": "Почта"}, {"name": "Прокси"}])
    pv = client.post(f"/api/registries/{en['id']}/import/preview", json={"text": "login,Email,proxy,color\na1,a@m,px,red\n"}).json()
    assert pv["header"] is True and pv["total"] == 1
    assert [c["field_id"] for c in pv["columns"]] == [fid(en, "Логин"), fid(en, "Почта"), fid(en, "Прокси"), None]
    # обязательный список-статус: новая запись без него получает первое значение, явная очистка — ошибка
    acc = mk(client, "Аккаунты", [{"name": "Логин", "unique": True},
                                  {"name": "Статус", "kind": "status", "required": True, "opts": {"values": ["подготовка", "готов"]}}])
    out = client.post(f"/api/registries/{acc['id']}/import", json={"text": "acc-1\nacc-2", "header": False,
                                                                   "mapping": {"0": fid(acc, "Логин")}}).json()
    assert out["created"] == 2
    rows = client.get(f"/api/registries/{acc['id']}/records").json()["rows"]
    assert {r["data"][str(fid(acc, "Статус"))] for r in rows} == {"подготовка"}
    r = client.post(f"/api/registries/{acc['id']}/records", json={"values": {"Логин": "acc-3", "Статус": ""}})
    assert r.status_code == 400 and "обязательное" in r.json()["error"]


# ---------- фильтры, обратные ссылки, заготовки ----------

def test_filters_views_search_sort(client, today):
    reg = mk(client, "Аккаунты", [{"name": "Логин"}, {"name": "Статус", "kind": "status",
                                                      "opts": {"values": ["готов", "бан"]}},
                                  {"name": "Дней", "kind": "number"}, {"name": "До", "kind": "date"}])
    for k, st in enumerate(["готов", "бан", "готов", "готов"]):
        add(client, reg["id"], **{"Логин": f"acc-{k}", "Статус": st, "Дней": 10 - k,
                                  "До": (today + timedelta(days=k * 5 - 1)).isoformat()})
    st = fid(reg, "Статус")
    v = client.post(f"/api/registries/{reg['id']}/views", json={"name": "Готовы",
                                                                "filters": [{"field_id": st, "op": "eq", "value": "готов"}]})
    assert v.status_code == 200
    full = client.get(f"/api/registries/{reg['id']}").json()
    assert full["view_counts"] == {str(v.json()["id"]): 3} and full["views"][0]["name"] == "Готовы"
    lst = client.get(f"/api/registries/{reg['id']}/records", params={"view": v.json()["id"], "sort": fid(reg, "Дней")}).json()
    assert [r["title"] for r in lst["rows"]] == ["acc-3", "acc-2", "acc-0"] and lst["total"] == 4
    flt = json.dumps([{"field_id": fid(reg, "До"), "op": "overdue"}])
    assert [r["title"] for r in client.get(f"/api/registries/{reg['id']}/records",
                                           params={"filters": flt}).json()["rows"]] == ["acc-0"]
    flt = json.dumps([{"field_id": fid(reg, "Дней"), "op": "gt", "value": 8}])
    assert client.get(f"/api/registries/{reg['id']}/records", params={"filters": flt}).json()["count"] == 2
    assert client.get(f"/api/registries/{reg['id']}/records", params={"q": "ACC-2"}).json()["count"] == 1
    assert client.get(f"/api/registries/{reg['id']}/records", params={"filters": "{"}).status_code == 400
    assert client.delete(f"/api/views/{v.json()['id']}").status_code == 200


def test_backlinks_templates_and_delete_clears_refs(client):
    prox = client.post("/api/registries/template", json={"key": "proxies"}).json()
    acc = client.post("/api/registries/template", json={"key": "accounts"}).json()
    ref = next(f for f in acc["fields"] if f["kind"] == "ref")
    assert ref["name"] == "Прокси" and ref["opts"]["registry_id"] == prox["id"]
    assert acc["opts"]["note"].startswith("Реестр не хранит паролей")
    p = add(client, prox["id"], **{"Имя": "mp-ru-120"})
    a = add(client, acc["id"], **{"Логин": "acc-0707", "Статус": "готов", "Прокси": "mp-ru-120"})
    rows = client.get(f"/api/registries/{prox['id']}/records").json()["rows"]
    assert rows[0]["back"] == {str(ref["id"]): [{"id": a["id"], "title": "acc-0707"}]}
    card = client.get(f"/api/records/{p['id']}").json()
    assert card["back"][str(ref["id"])][0]["title"] == "acc-0707"
    full = client.get(f"/api/registries/{prox['id']}").json()
    assert full["incoming"][0]["registry"] == "Аккаунты" and full["summary"]["free"]["count"] == 0
    client.post("/api/records/delete", json={"ids": [p["id"]]})
    assert str(ref["id"]) not in client.get(f"/api/records/{a['id']}").json()["data"]
    assert client.get("/api/registries").json()["templates"][0]["exists"] is True
    # заготовка «Оплаты» — поля и подпись
    pay = client.post("/api/registries/template", json={"key": "payments"}).json()
    assert pay["pay"] and [f["kind"] for f in pay["fields"]] == ["text", "text", "money", "reminder"]


def test_bulk_update(client):
    reg = mk(client, "Аккаунты", [{"name": "Логин"}, {"name": "Статус", "kind": "status",
                                                      "opts": {"values": ["готов", "бан"]}}])
    ids = [add(client, reg["id"], **{"Логин": f"a{k}", "Статус": "готов"})["id"] for k in range(3)]
    r = client.post(f"/api/registries/{reg['id']}/records/bulk", json={"ids": ids[:2], "values": {"Статус": "бан"}})
    assert r.json() == {"updated": 2}
    assert last_group(client)["summary"] == "Изменил 2 записей в «Аккаунты»: статус"
    assert undo(client, last_group(client)["group_id"]).status_code == 200


# ---------- скрипты и Гермес ----------

def test_ext_api_needs_token_and_upserts(client):
    reg = mk(client, "Прокси", [{"name": "Имя", "unique": True}, {"name": "Отклик, мс", "kind": "number"},
                                {"name": "Статус", "kind": "status", "opts": {"values": ["живой", "не отвечает"]}}])
    body = {"registry": "Прокси", "match": {"Имя": "mp-ru-120"}, "values": {"Статус": "живой", "Отклик, мс": 312}}
    assert client.post("/api/ext/records", json=body).status_code == 401
    assert client.post("/api/ext/records", json=body, headers={"authorization": "Bearer wrong"}).status_code == 401
    r = client.post("/api/ext/records", json=body, headers=AUTH).json()
    assert (r["created"], r["updated"]) == (1, 0)
    r = client.post("/api/ext/records", headers=AUTH, json={"registry": reg["id"], "items": [
        {"match": {"Имя": "MP-RU-120"}, "values": {"Статус": "не отвечает", "Отклик, мс": ""}},
        {"match": {"Имя": "mp-ru-121"}, "values": {"Статус": "плохо"}}]}).json()
    assert (r["created"], r["updated"]) == (0, 1) and "Можно: живой" in r["errors"][0]["error"]
    g = last_group(client)
    assert (g["actor"], g["source"]) == ("system", "api") and g["summary"] == "Скрипт: «Прокси» — 1 обновлено"
    assert client.get(f"/api/registries/{reg['id']}").json()["count"] == 1


def test_mcp_registry_tools_and_proposals(client):
    init(client)
    tools = {t["name"] for t in rpc(client, "tools/list").json()["result"]["tools"]}
    assert {"list_registries", "find_records", "get_record", "create_record", "update_record", "mark_paid"} <= tools
    prop = {t["name"]: t for t in rpc(client, "tools/list").json()["result"]["tools"]}["propose_changes"]
    assert "create_registry" in prop["description"]
    reg, rec = payments(client, date_="2027-01-31")
    regs = call(client, "list_registries")["_data"]["registries"]
    assert regs[0]["name"] == "Оплаты" and regs[0]["fields"][2]["kind"] == "reminder"
    found = call(client, "find_records", registry="Оплаты", q="vps")["_data"]
    assert found["found"] == 1 and found["records"][0]["Сумма"] == 1290
    paid = call(client, "mark_paid", record_id=rec["id"])["_data"]
    assert paid["Следующий платёж"]["дата"] == "2027-02-28"
    g = last_group(client)
    assert (g["actor"], g["source"]) == ("hermes", "mcp") and g["summary"].startswith("Оплачено: «VPS»")
    new = call(client, "create_record", registry="Оплаты", values={"Сервис": "Прокси", "Сумма": "3 490"})["_data"]
    assert new["Сумма"] == 3490
    bad = call(client, "update_record", record_id=new["id"], values={"Сумма": "много"})
    assert bad["isError"] and "ожидается сумма" in bad["content"][0]["text"]
    assert "Читает запись" not in json.dumps(call(client, "get_record", record_id=new["id"])["_data"])
    # поля и реестры — только предложением
    assert "create_registry" not in tools and "add_field" not in tools
    p = call(client, "propose_changes", title="Завести учёт SIM", changes=[
        {"tool": "create_registry", "args": {"name": "SIM", "fields": [
            "Номер", {"name": "Оператор", "kind": "status", "values": ["МТС", "Билайн"]}]}},
        {"tool": "add_field", "args": {"registry": "SIM", "name": "Оплата", "kind": "ref", "target": "Оплаты"}},
        {"tool": "create_record", "args": {"registry": "SIM", "values": {"Номер": "+7 900", "Оператор": "мтс",
                                                                         "Оплата": "Прокси"}}},
        {"tool": "update_record", "args": {"record_id": new["id"], "values": {"Сумма": 3600}}}])["_data"]
    assert client.get("/api/registries").json()["items"][-1]["name"] == "Оплаты"  # пока ничего не создано
    r = client.post(f"/api/proposals/{p['proposal_id']}/accept", json={})
    assert r.status_code == 200, r.text
    sim = client.get("/api/registries").json()["items"][-1]
    assert sim["name"] == "SIM" and sim["count"] == 1
    assert client.get(f"/api/records/{new['id']}").json()["data"][str(fid(reg, "Сумма"))] == 3600


def test_hermes_words_for_registry_tools(client):
    from taskhub import activity as A

    assert A.taskhub_tool("mcp_taskhub_find_records") == "find_records"
    assert A.TASKHUB_WORDS["mark_paid"].startswith("Отмечает «Оплачено»")


def test_done_note_asks_hermes_only_with_registries(hclient, fake_hermes):
    t = hclient.post("/api/tasks", json={"title": "Подготовить 20 аккаунтов"}).json()
    full = hclient.post(f"/api/tasks/{t['id']}/items", json={"text": "Завести почты"}).json()
    item = full["items"][0]["id"]
    hclient.patch(f"/api/items/{item}", json={"done_note": "почты a.0701–a.0720 заведены"})
    time.sleep(0.3)
    assert not [c for c in fake_hermes.STATE["calls"] if "[Task Hub]" in c["message"]]  # реестров нет — молчим
    mk(hclient, "Аккаунты", [{"name": "Логин"}])
    hclient.patch(f"/api/items/{item}", json={"done_note": "почты a.0701–a.0720 заведены, 20 шт."})
    for _ in range(60):
        calls = [c for c in fake_hermes.STATE["calls"] if "[Task Hub]" in c["message"]]
        if calls:
            break
        time.sleep(0.05)
    # в подсказке хода — только номера: текст пункта и заметки Гермес читает сам из get_task
    assert len(calls) == 1 and f"item_id={item}" in calls[0]["message"]
    assert "Завести почты" not in calls[0]["message"] and "a.0701" not in calls[0]["message"]
    assert f"task_id={t['id']}" in calls[0]["message"] and "propose_changes" in calls[0]["message"]
    assert calls[0]["session_id"].startswith(f"taskhub-task-{t['id']}-")
    # та же запись ещё раз — не дёргаем
    hclient.patch(f"/api/items/{item}", json={"done_note": "почты a.0701–a.0720 заведены, 20 шт."})
    time.sleep(0.3)
    assert len([c for c in fake_hermes.STATE["calls"] if "[Task Hub]" in c["message"]]) == 1


# ---------- скорость ----------

def test_10k_records_fast(client, db):
    reg = mk(client, "Большой", [{"name": "Логин"}, {"name": "Статус", "kind": "status", "opts": {"values": ["a", "b"]}},
                                 {"name": "Число", "kind": "number"}, {"name": "Дата", "kind": "date"}])
    a, b, c, d = (str(f["id"]) for f in reg["fields"])
    db.add_all(Record(registry_id=reg["id"], data={a: f"acc-{k:05d}", b: "ab"[k % 2], c: k, d: "2026-12-24"}, meta={},
                      pos=k) for k in range(10000))
    db.commit()
    t0 = time.perf_counter()
    r = client.get(f"/api/registries/{reg['id']}/records", params={"sort": b, "desc": True})
    dt = time.perf_counter() - t0
    assert r.status_code == 200 and r.json()["count"] == 10000
    assert dt < 1.5, f"10 000 записей за {dt:.2f} с"
    t0 = time.perf_counter()
    assert client.get(f"/api/registries/{reg['id']}").status_code == 200
    assert time.perf_counter() - t0 < 1.5
