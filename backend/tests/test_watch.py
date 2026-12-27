"""«Слежение» (1.9.9): три неудачи — одна задача и одно сообщение, восстановление, тихие часы, сертификат, диск, программы,
запрет внутренних адресов. Сеть подменяется: наружу тесты не ходят."""
from __future__ import annotations

import socket
from datetime import timedelta

import httpx
import pytest

from taskhub import balances as B
from taskhub import watch as W
from taskhub.models import Notice, Watch, WatchEvent, utcnow

PUB = "93.184.216.34"
R = W.Result


@pytest.fixture
def net(monkeypatch):
    """Имена разрешаются в открытый адрес, страницы отдаёт pages[url], порты — ports."""
    class Net:
        pages: dict = {}
        ports: set = set()
        ip = PUB
        hits: list = []

    n = Net()
    n.pages, n.ports, n.hits = {}, set(), []

    def resolve(host, port, proto=0):
        if host == "nope.example":
            raise socket.gaierror
        ip = host if host[0].isdigit() else n.ip
        return [(2, 1, 6, "", (ip, port))]

    def handle(req: httpx.Request) -> httpx.Response:
        n.hits.append(str(req.url))
        r = n.pages.get(str(req.url), httpx.Response(200, text="Каталог товаров"))
        if isinstance(r, Exception):
            raise r
        return r

    class Sock:
        def close(self):
            pass

    def connect(addr, timeout=None):
        if addr not in n.ports:
            raise ConnectionRefusedError
        return Sock()

    monkeypatch.setattr(B, "_resolve", resolve)
    monkeypatch.setattr(W, "_transport", httpx.MockTransport(handle))
    monkeypatch.setattr(W, "_connect", connect)
    return n


def add(client, code=200, **kw):
    r = client.post("/api/watch", json={"kind": "site", "name": "Магазин", "target": "shop.example.ru", **kw})
    assert r.status_code == code, r.text
    return r.json()


def step(db, wid, r, times=1):
    """Итоги проверок подряд, между ними прошло пять минут."""
    w = db.get(Watch, wid)
    db.refresh(w)
    for _ in range(times):
        w.fail_at = None
        W.apply(db, w, r)
    db.commit()
    return w


def notes(db):
    return [n.text for n in db.query(Notice).filter_by(kind="watch").order_by(Notice.id)]


def tasks(client):
    return [t for t in client.get("/api/tasks").json() if t["tag"] == "слежение"]


def test_own_rows_and_first_check(client, net):
    o = client.get("/api/watch").json()
    assert [x["kind"] for x in o["items"]] == ["disk", "units"] and o["bad"] == 0
    assert o["items"][0]["state"] == "new" and o["items"][1]["state"] == "off"
    x = add(client)
    assert (x["state"], x["short"], x["error"]) == ("ok", "shop.example.ru", None) and x["events"][0]["text"] == "начали следить"
    assert net.hits == ["https://shop.example.ru"]
    assert [i for i in x["hours"] if i is not None] == [1]
    assert client.post("/api/watch/check").json()["items"][1]["state"] == "ok"  # диск проверен


def test_three_fails_one_task_then_recovery(client, db, net, at):
    at("12:00")
    x = add(client)
    step(db, x["id"], R(False, "ошибка 502"), 2)
    assert client.get(f"/api/watch/{x['id']}").json()["state"] == "trying" and not tasks(client) and not notes(db)
    step(db, x["id"], R(False, "ошибка 502"), 4)
    c = client.get(f"/api/watch/{x['id']}").json()
    assert c["state"] == "bad" and c["tasks"][0]["title"] == "Не отвечает: Магазин" and client.get("/api/counts").json()["watch_bad"] == 1
    assert len(tasks(client)) == 1 and tasks(client)[0]["day"] == client.get("/api/counts").json()["today"]
    assert notes(db) == ["«Магазин» не отвечает: ошибка 502. Задача — в «Моём дне»."]
    n = db.query(Notice).filter_by(kind="watch").one()
    n.sent_at = utcnow()
    w = db.get(Watch, x["id"])
    w.since = utcnow() - timedelta(minutes=35)
    db.commit()
    step(db, x["id"], R(True))
    assert notes(db)[1:] == ["«Магазин» снова работает, не отвечал 35 мин."]
    assert tasks(client)[0]["state"] == "done" and client.get("/api/counts").json()["watch_bad"] == 0
    e = client.get(f"/api/watch/{x['id']}").json()["events"][0]
    assert e["kind"] == "down" and e["ended_at"] and e["took"]
    # вторая поломка — новая задача
    step(db, x["id"], R(False, "ошибка 502"), 3)
    assert len(tasks(client)) == 2


def test_quick_clicks_are_one_fail(client, db, net, monkeypatch):
    monkeypatch.setattr(W, "CHECK_GAP", 0)
    x = add(client)
    net.pages["https://shop.example.ru"] = httpx.Response(502)
    for _ in range(5):
        r = client.post(f"/api/watch/{x['id']}/check").json()
    assert r["state"] == "trying" and r["error"] == "ошибка 502" and db.get(Watch, x["id"]).fails == 1


def test_quiet_hours_one_message(client, db, net, at):
    at("02:00")
    x, y = add(client), add(client, name="VPN", target="vpn.example.ru", night=True)
    step(db, x["id"], R(False, "ошибка 502"), 3)
    step(db, y["id"], R(False, "ошибка 502"), 3)
    now = utcnow()
    n1, n2 = db.query(Notice).filter_by(kind="watch").order_by(Notice.id)
    assert n1.due_at > now + timedelta(hours=1) and n2.due_at <= now + timedelta(seconds=5)
    step(db, x["id"], R(True))
    db.expire_all()
    assert len(notes(db)) == 2 and notes(db)[0].startswith("«Магазин» снова работает") and "Было с " in notes(db)[0]


def test_task_done_by_hand_is_not_repeated(client, db, net):
    x = add(client)
    step(db, x["id"], R(False, "ошибка 502"), 3)
    tid = tasks(client)[0]["id"]
    assert client.post(f"/api/tasks/{tid}/complete", json={}).status_code == 200
    step(db, x["id"], R(False, "ошибка 502"), 3)
    assert len(tasks(client)) == 1
    client.delete(f"/api/tasks/{tid}")
    step(db, x["id"], R(True))
    assert client.get(f"/api/watch/{x['id']}").json()["state"] == "ok"


def test_without_task(client, db, net):
    x = add(client, task=False)
    step(db, x["id"], R(False, "ошибка 502"), 3)
    assert not tasks(client) and notes(db) == ["«Магазин» не отвечает: ошибка 502."]


def test_certificate(client, db, net):
    x = add(client)
    soon = utcnow() + timedelta(days=6, hours=1)
    step(db, x["id"], R(True, cert_until=soon), 3)
    c = client.get(f"/api/watch/{x['id']}").json()
    assert (c["state"], c["cert_days"]) == ("cert", 6) and len(tasks(client)) == 1 and len(notes(db)) == 1
    assert tasks(client)[0]["title"] == f"Продлить сертификат «Магазин» — до {soon:%d.%m.%Y}"
    step(db, x["id"], R(True, cert_until=utcnow() + timedelta(days=89)))
    assert client.get(f"/api/watch/{x['id']}").json()["state"] == "ok" and tasks(client)[0]["state"] == "done"
    y = add(client, target="b.example.ru", cert=False)
    step(db, y["id"], R(True, cert_until=soon))
    assert client.get(f"/api/watch/{y['id']}").json()["state"] == "ok"


def test_disk(client, db, net, monkeypatch):
    from collections import namedtuple

    U = namedtuple("U", "total used free")
    monkeypatch.setattr(W.shutil, "disk_usage", lambda p: U(45, 41, 2))
    d = client.get("/api/watch").json()["items"][0]
    r = client.post(f"/api/watch/{d['id']}/check").json()
    assert r["state"] == "bad" and r["value"]["pct"] == 95 and tasks(client)[0]["title"] == "Освободить место на сервере: занято 95 %"
    r = client.patch(f"/api/watch/{d['id']}", json={"warn": 97}).json()
    assert r["state"] == "ok" and tasks(client)[0]["state"] == "done"
    assert client.patch(f"/api/watch/{d['id']}", json={"warn": 20}).status_code == 400
    assert client.delete(f"/api/watch/{d['id']}").status_code == 400


def test_units(client, db, net, monkeypatch):
    monkeypatch.setattr(W, "_demo_units", {"a.service": ("Панель", True), "b.service": ("Бот", True), "c.service": ("Лишняя", False)})
    u = client.get("/api/watch").json()["items"][-1]
    assert {x["n"] for x in client.get("/api/watch/units").json()["items"]} == {"Панель", "Бот", "Лишняя"}
    r = client.patch(f"/api/watch/{u['id']}", json={"units": [{"u": "a.service", "n": "Панель"}, {"u": "b.service", "n": "Бот"}]}).json()
    assert r["state"] == "ok" and r["value"] == {"on": 2, "total": 2, "down": []}
    W._demo_units["b.service"] = ("Бот", False)
    for _ in range(3):
        db.expire_all()
        w = db.get(Watch, u["id"])
        w.fail_at = None
        db.commit()
        W.tick(client.app.state.sessionmaker)
    assert tasks(client)[0]["title"] == "Программы на сервере: не запущено: Бот"
    for bad in ("--help.service", "x; reboot", "a.timer", "../a.service"):
        assert client.patch(f"/api/watch/{u['id']}", json={"units": [{"u": bad}]}).status_code == 400
    r = client.patch(f"/api/watch/{u['id']}", json={"units": []}).json()
    assert r["state"] == "off" and tasks(client)[0]["state"] == "done"


def test_systemctl_output(monkeypatch):
    out = {
        "list-units": "a.service loaded active running A\nssh.service loaded active running S\nnginx.service loaded failed failed N\nevil$(x).service x\n",
        "show": "Id=a.service\nDescription=Моя панель\nFragmentPath=/etc/systemd/system/a.service\nActiveState=active\n\n"
                "Id=ssh.service\nDescription=OpenSSH\nFragmentPath=/usr/lib/systemd/system/ssh.service\nActiveState=active\n\n"
                "Id=nginx.service\nDescription=nginx=web\nFragmentPath=/usr/lib/systemd/system/nginx.service\nActiveState=failed\n",
    }
    monkeypatch.setattr(W, "_demo_units", None)
    monkeypatch.setattr(W.shutil, "which", lambda n: "/bin/systemctl")
    monkeypatch.setattr(W, "_systemctl", lambda *a: out[a[0]])
    assert W.unit_choices() == [{"u": "nginx.service", "n": "nginx=web", "on": False}, {"u": "a.service", "n": "Моя панель", "on": True}] or \
        {x["u"] for x in W.unit_choices()} == {"nginx.service", "a.service"}
    r = W.check_units([{"u": "a.service", "n": "Панель"}, {"u": "nginx.service", "n": "Веб"}, {"u": "gone.service", "n": "Нет такой"}])
    assert not r.ok and r.error == "не запущено: Веб, Нет такой"


def test_site_answers(net):
    def get(resp, word=None):
        net.pages["https://a.ru/"] = resp
        r = W.check_site("https://a.ru/", word)
        return r.error or "ok"

    assert [get(httpx.Response(c)) for c in (200, 204, 401, 403, 429)] == ["ok"] * 5
    assert get(httpx.Response(404)) == "страница не найдена (404)" and get(httpx.Response(503)) == "ошибка 503"
    assert get(httpx.Response(200, text="Наш КАТАЛОГ"), "каталог") == "ok"
    assert get(httpx.Response(200, text="Ошибка базы"), "Каталог") == "на странице нет слова «Каталог»"
    assert get(httpx.ConnectTimeout("x")) == "не ответил за 15 секунд"
    assert get(httpx.ConnectError("[SSL: CERTIFICATE_VERIFY_FAILED] certificate has expired")) == "сертификат истёк"
    assert get(httpx.ConnectError("refused")) == "соединение не устанавливается"
    assert get(httpx.Response(302, headers={"location": "/"})) == "сайт переадресует по кругу"
    assert get(httpx.Response(301, headers={"location": "https://b.ru/x"})) == "ok" and net.hits[-1] == "https://b.ru/x"


def test_no_inner_addresses(client, net):
    for t in ("http://127.0.0.1:8781/", "https://10.0.0.5/", "http://169.254.169.254/latest", "http://[::1]/"):
        if "[" in t:
            net.ip = "::1"
        assert "внутреннюю сеть" in add(client, 400, target=t)["error"]
    net.ip = PUB
    assert "внутреннюю сеть" in add(client, 400, kind="port", target="192.168.0.1:22")["error"]
    # переадресация внутрь — тоже отказ, внутрь не ходим
    net.pages["https://a.ru/"] = httpx.Response(302, headers={"location": "http://127.0.0.1:8781/api/tasks"})
    r = W.check_site("https://a.ru/", None)
    assert not r.ok and "внутреннюю сеть" in r.error and all("127.0.0.1" not in h for h in net.hits)


def test_ports_and_form_errors(client, net):
    net.ports.add((PUB, 443))
    assert add(client, kind="port", name="VPN", target="vpn.example.ru:443")["state"] == "ok"
    assert add(client, kind="port", name="VPN 2", target="tcp://vpn.example.ru:8443/")["error"] == "соединение не устанавливается"
    for kw in ({"target": ""}, {"target": "ftp://a.ru"}, {"target": "https://u:p@a.ru"}, {"target": "a.ru b"}, {"kind": "port", "target": "a.ru"},
               {"kind": "port", "target": "a.ru:99999"}, {"kind": "disk"}, {"target": "https://nope.example"}, {"task": "да"},
               {"extra": 1}, {"kind": "port", "name": "Дубль", "target": "vpn.example.ru:443"}):
        assert add(client, 400, **kw)["error"]
    assert add(client, name="", target="https://b.example.ru/path")["name"] == "b.example.ru/path"


def test_pause_off_edit_delete(client, db, net):
    x = add(client)
    step(db, x["id"], R(False, "ошибка 502"), 3)
    r = client.post(f"/api/watch/{x['id']}/pause", json={"hours": 1}).json()
    assert r["state"] == "paused" and client.get("/api/counts").json()["watch_bad"] == 0
    n = len(net.hits)
    W.tick(client.app.state.sessionmaker)
    assert len(net.hits) == n
    assert client.post(f"/api/watch/{x['id']}/pause", json={"hours": 0}).json()["state"] == "bad"
    # другой адрес: прежняя поломка и её задача закрыты, проверен новый
    r = client.patch(f"/api/watch/{x['id']}", json={"target": "https://new.example.ru"}).json()
    assert r["state"] == "ok" and tasks(client)[0]["state"] == "done" and notes(db) == []
    r = client.patch(f"/api/watch/{x['id']}", json={"enabled": False}).json()
    assert r["state"] == "off" and client.post(f"/api/watch/{x['id']}/check").status_code == 400
    assert client.patch(f"/api/watch/{x['id']}", json={"enabled": True}).json()["state"] == "ok"
    assert client.delete(f"/api/watch/{x['id']}").status_code == 200 and client.get(f"/api/watch/{x['id']}").status_code == 404
    assert db.query(WatchEvent).count() == 0


def test_server_without_internet_is_not_an_alarm(client, db, net, monkeypatch):
    x = add(client)
    monkeypatch.setattr(W, "_transport", None)
    monkeypatch.setattr(B, "allow_local", lambda: False)
    monkeypatch.setattr(W, "check_site", lambda *a: R(False, "соединение не устанавливается"))
    for _ in range(4):
        W.tick(client.app.state.sessionmaker)
    db.expire_all()
    assert db.get(Watch, x["id"]).fails == 0
    net.ports.add(("1.1.1.1", 443))
    W.tick(client.app.state.sessionmaker)
    db.expire_all()
    assert db.get(Watch, x["id"]).fails == 1


def test_hours(client, db, net):
    x = add(client)
    w = db.get(Watch, x["id"])
    now = utcnow()
    w.created_at = now - timedelta(hours=9, minutes=30)
    db.add(WatchEvent(watch_id=w.id, kind="down", at=now - timedelta(hours=5, minutes=30), ended_at=now - timedelta(hours=4, minutes=30)))
    db.commit()
    h = client.get(f"/api/watch/{x['id']}").json()["hours"]
    assert h == [None] * 14 + [1] * 4 + [0] * 2 + [1] * 4


def test_hermes_has_no_watch_tools():
    from pathlib import Path

    assert "watch" not in (Path(W.__file__).parent / "mcp_server.py").read_text(encoding="utf-8")
