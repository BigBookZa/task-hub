"""Цепочки на телефоне (1.9.5): новое название, запуск шаблона к вехе, когда готов шаг, вехи и записи цепочки."""
import json
from datetime import timedelta

from sqlalchemy import select
from taskhub.models import Change

from test_core import mk_template
from test_goals import goal, iso
from test_registries import add, fid, last_group, mk, undo


def run(client, tpl, start, name="П-07", **kw):
    return client.post(f"/api/templates/{tpl['id']}/run", json={"start": iso(start), "name": name, "n": 20, **kw})


def chain(client, cid):
    return client.get(f"/api/chains/{cid}").json()


def test_rename_chain(client, today):
    ch = run(client, mk_template(client), today).json()
    r = client.patch(f"/api/chains/{ch['id']}", json={"name": "  П-08 зимняя "})
    assert r.status_code == 200 and r.json()["name"] == "П-08 зимняя"
    g = last_group(client)
    assert g["summary"] == "Переименовал цепочку «П-07» в «П-08 зимняя»"
    # то же название — журнал не растёт
    assert client.patch(f"/api/chains/{ch['id']}", json={"name": "П-08 зимняя"}).status_code == 200
    assert last_group(client)["group_id"] == g["group_id"]
    assert client.patch(f"/api/chains/{ch['id']}", json={"name": " "}).status_code == 400
    assert client.patch("/api/chains/999", json={"name": "x"}).status_code == 404
    assert undo(client, g["group_id"]).status_code == 200
    assert chain(client, ch["id"])["name"] == "П-07"


def test_run_template_to_milestone(client, today):
    tpl = mk_template(client)
    g = goal(client, name="Машина", kind="accum", target=100, unit="₽", deadline=iso(today + timedelta(days=90)))
    m = client.post(f"/api/goals/{g['id']}/milestones", json={
        "name": "20 живых", "day": iso(today + timedelta(days=30)),
        "links": [{"type": "template", "id": tpl["id"], "label": x} for x in ("П-07", "П-08")]}).json()["milestones"][0]

    def links():
        return [(x["type"], x["name"]) for x in client.get(f"/api/goals/{g['id']}").json()["milestones"][0]["links"]]

    # цепочка встаёт на место «ещё не запущенного» шаблона с тем же названием, «Откатить» возвращает и его
    ch = run(client, tpl, today, "П-08", milestone_id=m["id"]).json()
    assert links() == [("template", "П-07"), ("chain", "П-08")]
    act = last_group(client)
    assert act["summary"] == "Запустил шаблон «Партия» как П-08" and "к вехе «20 живых»" in act["detail"]
    assert chain(client, ch["id"])["milestones"] == [{"id": m["id"], "name": "20 живых", "goal_id": g["id"], "goal": "Машина",
                                                          "day": m["day"], "done": False}]
    assert undo(client, act["group_id"]).status_code == 200
    assert links() == [("template", "П-07"), ("template", "П-08")]
    assert client.get(f"/api/chains/{ch['id']}").status_code == 404

    # при запуске предлагаются невыполненные вехи; та, что ждёт этот шаблон, знает об этом
    assert client.get("/api/milestones").json() == [
        {"id": m["id"], "name": "20 живых", "day": m["day"], "goal_id": g["id"], "goal": "Машина", "templates": [tpl["id"], tpl["id"]]}]

    # такого названия в вехе нет — на место первого шаблона; шаблонов не осталось — добавляется к привязкам
    for name in ("П-09", "П-10", "П-11"):
        assert run(client, tpl, today, name, milestone_id=m["id"]).status_code == 200
    assert links() == [("chain", "П-09"), ("chain", "П-10"), ("chain", "П-11")]

    # вехи нет — ничего не создано; без вехи всё по-прежнему
    before = [c["name"] for c in client.get("/api/chains").json()]
    assert run(client, tpl, today, "П-12", milestone_id=999).status_code == 404
    assert [c["name"] for c in client.get("/api/chains").json()] == before
    free = run(client, tpl, today, "П-12").json()
    assert chain(client, free["id"])["milestones"] == []

    # цель закрыта — её вехи у цепочки не показываются
    cid = next(c["id"] for c in client.get("/api/chains").json() if c["name"] == "П-09")
    assert len(chain(client, cid)["milestones"]) == 1
    assert client.post(f"/api/goals/{g['id']}/close", json={}).status_code == 200
    assert chain(client, cid)["milestones"] == []
    assert client.get("/api/milestones").json() == []


def test_step_done_at(client, today):
    ch = run(client, mk_template(client), today).json()
    first = ch["steps"][0]
    assert first["done_at"] is None
    assert client.post(f"/api/tasks/{first['id']}/complete").status_code == 200
    steps = chain(client, ch["id"])["steps"]
    assert steps[0]["done_at"] and steps[0]["status"] == "done" and steps[1]["done_at"] is None
    assert client.post(f"/api/tasks/{first['id']}/reopen").status_code == 200
    assert chain(client, ch["id"])["steps"][0]["done_at"] is None


def test_chain_records(client, today):
    tpl = mk_template(client)
    a, b = (run(client, tpl, today, x).json() for x in ("П-07", "П-08"))
    reg = mk(client, "Аккаунты", [{"name": "Логин", "kind": "text"}, {"name": "Партия", "kind": "tasklink"},
                                  {"name": "Статус", "kind": "status", "opts": {"values": ["новый", "готов", "бан"]}}])
    for login, name, status in (("a1", "П-07", "новый"), ("a2", "П-07", "готов"), ("a3", "П-07", "бан"), ("b1", "П-08", "новый")):
        add(client, reg["id"], **{"Логин": login, "Партия": name, "Статус": status})
    add(client, reg["id"], **{"Логин": "свободный"})
    part, status = fid(reg, "Партия"), fid(reg, "Статус")
    assert chain(client, a["id"])["records"] == [{"registry_id": reg["id"], "registry": "Аккаунты", "field_id": part, "count": 3}]
    assert chain(client, b["id"])["records"][0]["count"] == 1

    def logins(*conds):
        flt = json.dumps([{"field_id": f, "op": "eq", "value": v} for f, v in conds])
        rows = client.get(f"/api/registries/{reg['id']}/records", params={"filters": flt}).json()["rows"]
        return sorted(r["title"] for r in rows)

    # «Все» у записей цепочки открывает реестр уже отобранным по ней; статусов в отборе может быть несколько
    assert logins((part, {"chain": a["id"]})) == ["a1", "a2", "a3"]
    assert logins((part, {"chain": a["id"]}), (status, ["новый", "бан"])) == ["a1", "a3"]

    # такой же отбор живёт и вкладкой: «Сохранить вкладкой» на телефоне
    r = client.post(f"/api/registries/{reg['id']}/views", json={"name": "Живые П-07", "filters": [
        {"field_id": part, "op": "eq", "value": {"chain": a["id"]}}, {"field_id": status, "op": "eq", "value": ["новый", "готов"]}]})
    assert r.status_code == 200, r.text
    now = client.get(f"/api/registries/{reg['id']}").json()
    assert [(v["name"], now["view_counts"][str(v["id"])]) for v in now["views"]] == [("Живые П-07", 2)]
    rows = client.get(f"/api/registries/{reg['id']}/records", params={"view": now["views"][0]["id"]}).json()["rows"]
    assert sorted(x["title"] for x in rows) == ["a1", "a2"]


def test_deleted_template_comes_back(app, client, today):
    """Шаги шаблона удалялись по два раза, журнал так их и записывал, а «Отменить» падало с ошибкой 500."""
    tpl = mk_template(client)
    ch = run(client, tpl, today).json()
    was = client.get(f"/api/templates/{tpl['id']}").json()

    def drop():
        assert client.delete(f"/api/templates/{tpl['id']}").status_code == 200
        return last_group(client)["group_id"]

    def back(gid):
        assert undo(client, gid).status_code == 200
        assert client.get(f"/api/templates/{tpl['id']}").json() == was
        assert chain(client, ch["id"])["template"]["id"] == tpl["id"]

    gid = drop()
    with app.state.sessionmaker() as db:
        xs = db.scalars(select(Change).where(Change.group_id == gid, Change.op == "delete")).all()
        assert sorted((x.entity, x.entity_id) for x in xs) == sorted({(x.entity, x.entity_id) for x in xs})
        assert len(xs) == 4
    back(gid)

    # в журнале, который записали прежние версии, шаги стоят дважды — откат возвращает и их
    gid = drop()
    with app.state.sessionmaker() as db:
        for x in db.scalars(select(Change).where(Change.group_id == gid, Change.entity == "template_step")).all():
            db.add(Change(**{c.key: getattr(x, c.key) for c in Change.__table__.columns if c.key != "id"}))
        db.commit()
    back(gid)
