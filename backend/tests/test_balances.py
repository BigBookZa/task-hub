"""Балансы сервисов (1.8.0; с 1.8.2 — «Следить за балансом» в «Оплатах») и платежи «за N дней»: разбор ответов,
ошибки без ключа и тела, шифрование ключа и его отсутствие в API, записи и MCP, защита адреса «своего сервиса», пороги
суммой и днями, автозакрытие, неудачи, «вручную», файл переноса без ключей; отметка «Оплат», перенос реестра
«Балансы», пополнения в «Истории оплат», «Не следить», плитка «Ниже порога»."""
import importlib.util
import json
import sqlite3
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import pytest
from test_mcp import call, init
from test_registries import add, fid, mk, payments

from taskhub import balances as B
from taskhub import clock, secretbox
from taskhub import registries as R
from taskhub.models import BalanceReading, Change, Notice, Record, ServiceSource, Task, utcnow

KEY = "sk-aitunnel-SECRETVALUE-1234abcd"
PUBLIC = [(2, 1, 6, "", ("93.184.216.34", 443))]


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv(secretbox.ENV, secretbox.new_key())
    monkeypatch.delenv("TASKHUB_BALANCE_ALLOW_LOCAL", raising=False)
    monkeypatch.setattr(B, "_resolve", lambda host, port, **kw: PUBLIC)
    monkeypatch.setattr(B, "CHECK_GAP", 0)
    yield
    B._transport = None


class Fake:
    """Поддельные сервисы: ответ по адресу, запоминает запросы."""

    def __init__(self):
        self.routes = {}
        self.seen = []

    def set(self, url, status=200, body=None, raise_=None, headers=None):
        self.routes[url] = (status, body, raise_, headers or {})

    def __call__(self, request: httpx.Request):
        self.seen.append(request)
        status, body, raise_, headers = self.routes[str(request.url)]
        if raise_:
            raise raise_
        content = body if isinstance(body, (bytes, str)) else json.dumps(body)
        return httpx.Response(status, content=content, headers=headers)


@pytest.fixture
def fake():
    f = Fake()
    B._transport = httpx.MockTransport(f)
    return f


AIT = B.PROVIDERS["aitunnel"]["url"]
KIE = B.PROVIDERS["kie"]["url"]
ELY = B.PROVIDERS["elysium"]["url"]


def svc(client, **body):
    r = client.post("/api/balances", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def check(client, rid):
    r = client.post(f"/api/balances/{rid}/check")
    assert r.status_code == 200, r.text
    return r.json()


def alerts(db):
    db.expire_all()
    return list(db.query(Task).filter(Task.title.like("Пополнить%")))


def bal_notices(db):
    return list(db.query(Notice).filter(Notice.kind == "balance"))


# ---------------- разбор ответов ----------------

def test_parse_aitunnel_balance_and_budget():
    assert B.parse("aitunnel", {"balance": 4999.55, "budget": 850.0}) == (4999.55, 850.0)
    assert B.parse("aitunnel", {"balance": 0}) == (0.0, None)


def test_parse_kie_checks_code_in_body():
    assert B.parse("kie", {"code": 200, "msg": "success", "data": 100.5}) == (100.5, None)
    with pytest.raises(B.BalanceError, match="ключ не подошёл"):
        B.parse("kie", {"code": 401, "msg": "bad"})
    with pytest.raises(B.BalanceError, match="технические работы"):
        B.parse("kie", {"code": 455})


def test_parse_elysium_balance():
    assert B.parse("elysium", {"balance": 12.5, "total_spent": 3.1}) == (12.5, None)
    assert B.parse("elysium", {"data": {"balance": "7.25"}}) == (7.25, None)


def test_parse_custom_path_and_missing_field():
    j = {"data": {"items": [{"bal": "1 234,5"}]}}
    assert B.parse("custom", j, "data.items.0.bal") == (1234.5, None)
    with pytest.raises(B.BalanceError, match="data.left"):
        B.parse("custom", j, "data.left")


# ---------------- запрос к сервису ----------------

def test_fetch_sends_key_in_header(fake):
    fake.set(AIT, body={"balance": 10})
    B.fetch(B.spec_of(ServiceSource(record_id=1, provider="aitunnel")), KEY)
    assert fake.seen[-1].headers["authorization"] == f"Bearer {KEY}"
    url = "https://bal.example.com/api/me"
    fake.set(url, body={"wallet": {"usd": 5}})
    src = ServiceSource(record_id=1, provider="custom", url=url, header="X-Api-Key", prefix="", path="wallet.usd")
    assert B.fetch(B.spec_of(src), KEY) == (5.0, None)
    assert fake.seen[-1].headers["x-api-key"] == KEY and "authorization" not in fake.seen[-1].headers


def test_fetch_errors_hide_key_and_body(fake):
    spec = B.spec_of(ServiceSource(record_id=1, provider="aitunnel"))
    cases = [(401, "ключ не подошёл (401)"), (429, "сервис просит проверять реже (429)"),
             (503, "сервис временно не отвечает (503)"), (404, "адрес проверки не найден (404)")]
    for status, want in cases:
        fake.set(AIT, status=status, body={"error": f"invalid key {KEY}"})
        with pytest.raises(B.BalanceError) as e:
            B.fetch(spec, KEY)
        assert e.value.message == want and KEY not in e.value.message and "invalid" not in e.value.message
    fake.set(AIT, raise_=httpx.ConnectError("boom " + KEY))
    with pytest.raises(B.BalanceError) as e:
        B.fetch(spec, KEY)
    assert e.value.message == "нет связи с сервисом"
    fake.set(AIT, body="<html>не json</html>")
    with pytest.raises(B.BalanceError, match="не JSON"):
        B.fetch(spec, KEY)


def test_fetch_does_not_follow_redirects(fake):
    fake.set(AIT, status=302, headers={"location": "https://evil.example/steal"})
    n = len(fake.seen)
    with pytest.raises(B.BalanceError, match="перенаправляет"):
        B.fetch(B.spec_of(ServiceSource(record_id=1, provider="aitunnel")), KEY)
    assert len(fake.seen) == n + 1  # ключ не ушёл по второму адресу


def test_custom_url_rules(monkeypatch):
    assert B.check_url("https://bal.example.com/x") == "https://bal.example.com/x"
    for bad, why in [("http://bal.example.com/x", "https://"), ("https://u:p@bal.example.com/", "без логина"),
                     ("https://bal.example.com/a b", "без пробелов")]:
        with pytest.raises(B.BalanceError, match=why):
            B.check_url(bad)
    for ip in ("10.0.0.5", "127.0.0.1", "169.254.169.254", "192.168.0.1", "::ffff:127.0.0.1", "::1"):
        monkeypatch.setattr(B, "_resolve", lambda host, port, ip=ip, **kw: [(2, 1, 6, "", (ip, 443))])
        with pytest.raises(B.BalanceError, match="внутреннюю сеть"):
            B.check_url("https://looks-public.example.com/")
    # положительный контроль локального режима (только для сценариев в браузере)
    monkeypatch.setenv("TASKHUB_BALANCE_ALLOW_LOCAL", "1")
    monkeypatch.setattr(B, "_resolve", lambda host, port, **kw: [(2, 1, 6, "", ("127.0.0.1", 80))])
    assert B.check_url("http://127.0.0.1:9/x")


# ---------------- ключи ----------------

def test_secretbox_roundtrip_bound_to_record(monkeypatch):
    blob = secretbox.seal(7, KEY)
    assert KEY.encode() not in blob and secretbox.unseal(7, blob) == KEY
    with pytest.raises(secretbox.SecretError):
        secretbox.unseal(8, blob)  # чужая запись
    monkeypatch.setenv(secretbox.ENV, secretbox.new_key())
    with pytest.raises(secretbox.SecretError, match="не расшифровывается"):
        secretbox.unseal(7, blob)
    monkeypatch.delenv(secretbox.ENV)
    assert not secretbox.available()
    with pytest.raises(secretbox.SecretError, match="TASKHUB_SECRET_KEY"):
        secretbox.seal(7, KEY)


def test_key_never_leaves_task_hub(client, db, fake):
    fake.set(AIT, body={"balance": 4999.55, "budget": 850})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY, threshold=500)
    rid = s["record_id"]
    assert s["key_set"] and s["key_hint"] == "abcd" and s["balance"] == 4999.55 and s["budget"] == 850
    texts = [json.dumps(s, ensure_ascii=False), client.get("/api/balances").text,
             client.get(f"/api/records/{rid}").text,
             client.get(f"/api/registries/{client.get('/api/balances').json()['registry_id']}").text,
             client.get("/api/journal").text, client.get(f"/api/balances/{rid}/readings").text]
    for t in texts:
        assert KEY not in t and "SECRETVALUE" not in t
    db.expire_all()
    rec = db.get(Record, rid)
    assert KEY not in json.dumps(rec.data, ensure_ascii=False) and KEY not in json.dumps(rec.meta, ensure_ascii=False)
    assert all(KEY not in json.dumps([c.before, c.after], ensure_ascii=False) for c in db.query(Change))
    src = db.get(ServiceSource, rid)
    assert src.key_enc and KEY.encode() not in src.key_enc
    # Гермес: инструментов балансов нет, запись видна без ключа
    init(client)
    from test_mcp import rpc

    names = [t["name"] for t in rpc(client, "tools/list").json()["result"]["tools"]]
    assert not [n for n in names if "balance" in n or "key" in n or "source" in n]
    got = call(client, "get_record", record_id=rid)["_data"]
    assert "Баланс" in json.dumps(got, ensure_ascii=False) and KEY not in json.dumps(got, ensure_ascii=False)


def test_key_requires_encryption_key(client, monkeypatch):
    monkeypatch.delenv(secretbox.ENV)
    r = client.post("/api/balances", json={"name": "kie", "provider": "kie", "key": KEY})
    assert r.status_code == 400 and "TASKHUB_SECRET_KEY" in r.text
    assert client.get("/api/balances").json()["available"] is False
    s = svc(client, name="kie", provider="kie")  # без ключа — можно, состояние «нет ключа»
    assert s["state"] == B.STATE_NOKEY and not s["key_set"]


def test_custom_service_validation(client):
    for body, why in [({"provider": "custom", "url": "http://x.example.com/"}, "https://"),
                      ({"provider": "custom"}, "адрес"),
                      ({"provider": "custom", "url": "https://x.example.com/", "header": "Bad Header"}, "Заголовок"),
                      ({"provider": "custom", "url": "https://x.example.com/", "path": "a..b"}, "Поле ответа"),
                      ({"provider": "nope"}, "Подключение"), ({"provider": "kie", "key": "short"}, "от 8"),
                      ({"provider": "kie", "key": "with space inside"}, "без пробелов"),
                      ({"provider": "kie", "extra": 1}, "Неизвестное поле")]:
        r = client.post("/api/balances", json={"name": "x", **body})
        assert r.status_code == 400 and why in r.json()["error"], (body, r.text)


# ---------------- пороги ----------------

def test_threshold_one_task_one_notice_then_autoclose(client, db, fake):
    fake.set(AIT, body={"balance": 312})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY, threshold=500)
    assert s["state"] == B.STATE_LOW
    ts = alerts(db)
    assert len(ts) == 1 and ts[0].title == "Пополнить «aitunnel» — баланс 312 ₽, порог 500 ₽" and ts[0].tag == "баланс"
    assert len(bal_notices(db)) == 1 and "Задача «Пополнить»" in bal_notices(db)[0].text
    check(client, s["record_id"])  # снова ниже — ни задачи, ни сообщения
    assert len(alerts(db)) == 1 and len(bal_notices(db)) == 1
    fake.set(AIT, body={"balance": 2312})
    s2 = check(client, s["record_id"])
    assert s2["state"] == B.STATE_OK
    t = alerts(db)[0]
    assert t.state == "done" and [c.text for c in t.comments] == ["Пополнено: 312 → 2 312 ₽"]


def test_closed_by_hand_not_repeated_until_recovery(client, db, fake):
    fake.set(KIE, body={"code": 200, "data": 900})
    s = svc(client, name="kie", provider="kie", key=KEY, threshold=1000)
    t = alerts(db)[0]
    assert "кредиты" in t.title
    assert client.post(f"/api/tasks/{t.id}/complete", json={}).status_code == 200
    fake.set(KIE, body={"code": 200, "data": 850})
    check(client, s["record_id"])
    assert len(alerts(db)) == 1  # закрыта руками, баланс всё ещё низкий — новой нет
    fake.set(KIE, body={"code": 200, "data": 5000})
    check(client, s["record_id"])
    fake.set(KIE, body={"code": 200, "data": 700})
    check(client, s["record_id"])
    assert len(alerts(db)) == 2 and len(bal_notices(db)) == 2  # поднялся и снова упал — новая


def test_days_threshold_from_spend_rate(client, db, fake):
    fake.set(ELY, body={"balance": 100})
    s = svc(client, name="elysium", provider="elysium", key=KEY, days_threshold=3)
    rid = s["record_id"]
    assert s["days_left"] is None and not alerts(db)  # истории меньше дня
    now = utcnow()
    db.query(BalanceReading).filter(BalanceReading.record_id == rid).delete()
    for d, v in ((3, 1000), (2, 800), (1, 600)):
        db.add(BalanceReading(record_id=rid, at=now - timedelta(days=d), value=v))
    db.commit()
    fake.set(ELY, body={"balance": 400})
    s = check(client, rid)
    assert s["days_left"] == 2 and s["state"] == B.STATE_LOW
    assert alerts(db)[0].title == "Пополнить «elysium» — хватит на ≈ 2 дня, порог 3 дня"


def test_days_left_ignores_topups():
    t0 = utcnow()
    pts = [(t0, 1000.0), (t0 + timedelta(days=1), 800.0), (t0 + timedelta(days=2), 1800.0),
           (t0 + timedelta(days=3), 1600.0)]
    assert B.days_left(pts, 1600.0) == 12  # расход 400 за 3 дня, пополнение +1000 не в счёт
    assert B.days_left(pts[:1], 1000.0) is None
    assert B.days_left([(t0, 5.0), (t0 + timedelta(days=2), 5.0)], 5.0) is None  # расхода нет


def test_threshold_edit_reevaluates(client, db, fake):
    fake.set(AIT, body={"balance": 600})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY, threshold=500)
    assert s["state"] == B.STATE_OK and not alerts(db)
    reg = client.get(f"/api/registries/{client.get('/api/balances').json()['registry_id']}").json()
    r = client.patch(f"/api/records/{s['record_id']}", json={"values": {str(fid(reg, 'Порог')): 700}})
    assert r.status_code == 200, r.text
    assert len(alerts(db)) == 1 and "порог 700 ₽" in alerts(db)[0].title


def test_three_failures_one_notice(client, db, fake):
    fake.set(AIT, status=401, body={})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY)
    for _ in range(3):
        s = check(client, s["record_id"])
    assert s["state"] == B.STATE_ERR and s["fails"] == 4 and s["error"] == "ключ не подошёл (401)"
    ns = bal_notices(db)
    assert len(ns) == 1 and "Не могу проверить баланс «aitunnel»: ключ не подошёл (401)" in ns[0].text
    assert "в карточке «aitunnel» в «Оплаты»" in ns[0].text and "Настройки" not in ns[0].text
    fake.set(AIT, body={"balance": 50})
    s = check(client, s["record_id"])
    assert s["fails"] == 0 and s["error"] is None and s["state"] == B.STATE_OK


def test_manual_threshold_on_edit_and_stale(client, db):
    s = svc(client, name="Хостинг", provider="manual", balance=1000, threshold=500)
    assert s["provider"] == "manual" and s["state"] == B.STATE_OK and s["checked"]
    reg = client.get(f"/api/registries/{client.get('/api/balances').json()['registry_id']}").json()
    client.patch(f"/api/records/{s['record_id']}", json={"values": {str(fid(reg, 'Баланс')): 300}})
    assert len(alerts(db)) == 1 and "баланс 300 ₽, порог 500 ₽" in alerts(db)[0].title
    rec = db.get(Record, s["record_id"])
    rec.meta = {**rec.meta, "manual_at": (utcnow() - timedelta(days=31)).isoformat()}
    db.commit()
    B.tick(client.app.state.sessionmaker)
    assert client.get("/api/balances").json()["items"][0]["state"] == B.STATE_STALE


def test_tick_checks_all_and_survives_errors(client, db, fake):
    fake.set(AIT, body={"balance": 1000})
    fake.set(KIE, raise_=httpx.ReadTimeout("slow"))
    svc(client, name="a", provider="aitunnel", key=KEY)
    svc(client, name="k", provider="kie", key=KEY)
    svc(client, name="без ключа", provider="elysium")
    SM = client.app.state.sessionmaker
    assert B.tick(SM) == {"checked": 1, "failed": 1}
    states = {x["name"]: x["state"] for x in client.get("/api/balances").json()["items"]}
    assert states == {"a": B.STATE_OK, "k": B.STATE_ERR, "без ключа": B.STATE_NOKEY}


def test_hourly_values_not_in_history(client, db, fake):
    fake.set(AIT, body={"balance": 1000})
    s = svc(client, name="a", provider="aitunnel", key=KEY)
    for v in (990, 980):
        fake.set(AIT, body={"balance": v})
        check(client, s["record_id"])
    ups = db.query(Change).filter(Change.entity == "record", Change.op == "update").count()
    assert ups == 0  # показания — в balance_reading, не в журнале
    assert len(client.get(f"/api/balances/{s['record_id']}/readings").json()["items"]) == 3


def test_fields_restored_and_key_cleared(client, db, fake):
    fake.set(AIT, body={"balance": 1})
    s = svc(client, name="a", provider="aitunnel", key=KEY)
    rid_reg = client.get("/api/balances").json()["registry_id"]
    reg = client.get(f"/api/registries/{rid_reg}").json()
    assert client.delete(f"/api/fields/{fid(reg, 'Порог')}").status_code == 200
    svc(client, name="b", provider="manual")
    names = [f["name"] for f in client.get(f"/api/registries/{rid_reg}").json()["fields"]]
    assert "Порог" in names
    r = client.delete(f"/api/balances/{s['record_id']}/key").json()
    assert not r["key_set"] and r["state"] == B.STATE_NOKEY


def test_export_file_has_no_keys(client, db, fake, tmp_path):
    fake.set(AIT, body={"balance": 1})
    svc(client, name="a", provider="aitunnel", key=KEY)
    db.expire_all()
    blob = db.query(ServiceSource).one().key_enc
    spec = importlib.util.spec_from_file_location("taskhub_ctl", Path(__file__).resolve().parents[2] / "installer" /
                                                  "taskhub_ctl.py")
    ctl = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ctl)
    db_path = Path(db.get_bind().url.database)
    snap = tmp_path / "snap.sqlite3"
    ctl.snapshot(db_path, snap)
    assert blob in snap.read_bytes()  # положительный контроль: в копии ключ был
    ctl.scrub_secrets(snap)
    raw = snap.read_bytes()
    assert blob not in raw and blob[2:14] not in raw
    c = sqlite3.connect(snap)
    assert c.execute("select count(*), count(key_enc) from service_source").fetchone() == (1, 0)
    c.close()


# ---------------- платежи: задача и напоминание за N дней ----------------

def test_payment_task_n_days_before(client, db, today):
    tz = ZoneInfo("Asia/Yekaterinburg")
    due = today + timedelta(days=2)
    reg, rec = payments(client, remind=2, date_=due.isoformat())
    assert R.tick(db) == {"notices": 1, "tasks": 1}
    db.commit()
    t = db.query(Task).filter(Task.title.like("Оплатить%")).one()
    assert t.day == today and t.title == f"Оплатить «VPS» — 1\u00a0290\u00a0₽ до {R._ru_date(due.isoformat())}"
    n = db.query(Notice).filter(Notice.kind == "payment").one()
    assert n.text.startswith("Через 2 дня платёж: «VPS» — 1\u00a0290\u00a0₽")
    assert R.tick(db) == {"notices": 0, "tasks": 0}
    db.commit()
    clock.set_today(tz, due)  # день платежа, не оплачено — ещё одно сообщение, задача та же
    assert R.tick(db) == {"notices": 1, "tasks": 0}
    db.commit()
    assert "Сегодня платёж" in db.query(Notice).filter(Notice.kind == "payment").order_by(Notice.id.desc()).first().text


def test_payment_outside_window_waits(client, db, today):
    payments(client, remind=1, date_=(today + timedelta(days=3)).isoformat())
    assert R.tick(db) == {"notices": 0, "tasks": 0}


def test_new_payment_takes_settings_default(client, db, today):
    assert client.get("/api/settings").json()["pay_remind_days"] == 0
    assert client.patch("/api/settings", json={"pay_remind_days": 5}).status_code == 200
    reg = mk(client, "Счета", [{"name": "Что"}, {"name": "Когда", "kind": "reminder"}])
    f = next(x for x in reg["fields"] if x["name"] == "Когда")
    assert "remind" not in f["opts"] and reg["pay"]["remind_default"] == 5
    rec = add(client, reg["id"], **{"Что": "Домен", "Когда": {"date": (today + timedelta(days=20)).isoformat()}})
    assert rec["data"][str(f["id"])]["remind"] == 5
    reg2 = mk(client, "Счета 2", [{"name": "Что"}, {"name": "Когда", "kind": "reminder", "opts": {"remind": 2}}])
    rec2 = add(client, reg2["id"], **{"Что": "SMS", "Когда": {"date": today.isoformat()}})
    assert rec2["data"][str(fid(reg2, "Когда"))]["remind"] == 2


# ---------------- 1.8.2: баланс — строка «Оплат» ----------------

def follow(client, rec_id, **body):
    r = client.post(f"/api/records/{rec_id}/balance", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_follow_payment_record_shows_balance_everywhere(client, db, fake, today):
    reg, rec = payments(client, date_=(today + timedelta(days=20)).isoformat())
    fake.set(AIT, body={"balance": 312, "budget": 1000})
    s = follow(client, rec["id"], provider="aitunnel", key=KEY, threshold=500, days_threshold=3)
    assert s["record_id"] == rec["id"] and s["balance"] == 312 and s["state"] == B.STATE_LOW and s["key_hint"] == "abcd"
    assert s["topup"] == "https://aitunnel.ru/" and s["unit"] == "₽"
    full = client.get(f"/api/registries/{reg['id']}").json()
    assert full["opts"]["system"] == "payments"  # отметка поставлена реестру, заведённому до 1.8.2
    sys_fields = [f for f in full["fields"] if f["opts"].get("sys")]
    assert {f["opts"]["sys"] for f in sys_fields} == set(B.SYS_KEYS) and not any(f["in_table"] for f in sys_fields)
    low = full["summary"]["low"]
    assert low["count"] == 1 and low["followed"] == 1 and low["first"]["title"] == "VPS" and low["first"]["balance"] == 312
    lst = client.get(f"/api/registries/{reg['id']}/records").json()
    assert lst["balances"][str(rec["id"])]["state"] == B.STATE_LOW
    card = client.get(f"/api/records/{rec['id']}").json()
    assert card["balance"]["threshold"] == 500 and card["balance"]["days_threshold"] == 3
    assert len(card["balance"]["readings"]) == 1 and [t["why"] for t in card["tasks"]] == ["пополнение"]
    assert "Пополнить «VPS» — баланс 312 ₽, порог 500 ₽" == alerts(db)[0].title
    for t in (json.dumps(card, ensure_ascii=False), json.dumps(lst, ensure_ascii=False)):
        assert KEY not in t
    # «Оплатить» и сумма работают как раньше, рядом с балансом
    assert client.post(f"/api/records/{rec['id']}/paid", json={}).status_code == 200


def test_follow_only_in_payments_and_settings_update(client, db, fake):
    other = mk(client, "Заметки", [{"name": "Что"}])
    r0 = add(client, other["id"], **{"Что": "x"})
    r = client.post(f"/api/records/{r0['id']}/balance", json={"provider": "manual"})
    assert r.status_code == 400 and "только у записей реестра «Оплаты»" in r.json()["error"]
    reg, rec = payments(client)
    s = follow(client, rec["id"], provider="manual", balance=900, threshold=500)
    assert s["provider"] == "manual" and s["balance"] == 900 and s["state"] == B.STATE_OK and s["checked"]
    s = follow(client, rec["id"], threshold=1000)  # без provider — подключение то же, меняется порог
    assert s["provider"] == "manual" and s["threshold"] == 1000 and s["state"] == B.STATE_LOW
    assert len(alerts(db)) == 1
    hist = client.get(f"/api/records/{rec['id']}").json()["history"]
    assert hist[0]["summary"] == "«VPS»: изменил настройки баланса"
    r = client.post(f"/api/records/{rec['id']}/balance", json={"provider": "manual", "key": KEY})
    assert r.status_code == 400 and "ключа нет" in r.json()["error"]


def test_renamed_payments_keeps_mark(client, fake):
    reg, rec = payments(client)
    follow(client, rec["id"], provider="manual", balance=10)
    assert client.patch(f"/api/registries/{reg['id']}", json={"name": "Платежи"}).status_code == 200
    s = svc(client, name="kie", provider="kie")  # новый сервис — в тот же переименованный реестр
    assert client.get("/api/balances").json()["registry_id"] == reg["id"]
    assert client.get(f"/api/records/{s['record_id']}").json()["registry_id"] == reg["id"]
    names = [x["name"] for x in client.get("/api/registries").json()["items"]]
    assert names.count("Платежи") == 1 and "Оплаты" not in names and "Балансы" not in names


def test_template_note_and_single_mark(client):
    r = client.post("/api/registries/template", json={"key": "payments"}).json()
    assert r["opts"]["system"] == "payments" and r["opts"]["note"] == R.PAY_NOTE
    assert "Следить за балансом" in r["opts"]["empty"]["text"]
    client.patch(f"/api/registries/{r['id']}", json={"name": "Мои оплаты"})
    r2 = client.post("/api/registries/template", json={"key": "payments"}).json()
    assert "system" not in r2["opts"]  # отметка — у одного реестра


def test_old_note_replaced_when_marked(client, db):
    reg = client.post("/api/registries/template", json={"key": "payments"}).json()
    r = db.get(R.Registry, reg["id"])
    r.opts = {k: v for k, v in r.opts.items() if k != "system"} | {"note": R.PAY_NOTE_OLD,
                                                                   "empty": {**r.opts["empty"], "text": R.PAY_EMPTY_OLD,
                                                                             "card_hint": R.PAY_HINT_OLD}}
    db.commit()
    assert client.get("/api/balances").json()["registry_id"] == reg["id"]
    opts = client.get(f"/api/registries/{reg['id']}").json()["opts"]
    assert opts["system"] == "payments" and opts["note"] == R.PAY_NOTE and opts["empty"]["text"] == R.PAY_EMPTY
    assert opts["empty"]["card_hint"] == R.PAY_HINT and opts["empty"]["add"] == "+ Сервис"


def _old_registry(client, db):
    """Реестр «Балансы», как его заводил 1.8.0."""
    old = [("name", "Сервис", "text", True, {})] + [(k, n, kd, True, o) for k, n, kd, o in B.FIELDS]
    r = R.create_registry(db, R.S.ME, "Балансы", [{"name": n, "kind": kd, "in_table": it, "opts": {**o, "sys": k}}
                                                   for k, n, kd, it, o in old] + [{"name": "Заметка", "kind": "text"}],
                          icon="card", opts={"system": "balances"})
    db.commit()
    return r


def test_migrate_old_balances_registry(client, db, fake):
    reg, vps = payments(client, name="aitunnel")
    old = _old_registry(client, db)
    f = {(x.opts or {}).get("sys") or x.name: x for x in R.fields_of(db, old.id)}
    rec = R.create_record(db, R.S.ME, old.id, {f["name"].id: "aitunnel", f["balance"].id: 312, f["threshold"].id: 500,
                                               f["Заметка"].id: "рабочий ключ"})
    db.flush()
    src = ServiceSource(record_id=rec.id, provider="aitunnel", fails=0)
    db.add(src)
    db.flush()
    B._store_key(src, KEY)
    db.add(BalanceReading(record_id=rec.id, value=312))
    man = R.create_record(db, R.S.ME, old.id, {f["name"].id: "Хостинг", f["balance"].id: 70})
    db.commit()
    rid, mid = rec.id, man.id
    out = B.migrate(db)
    db.commit()
    assert out["moved"] == 2 and out["dropped"] and out["registry_id"] == reg["id"]
    db.expire_all()
    assert db.get(R.Registry, old.id) is None
    names = [x["name"] for x in client.get("/api/registries").json()["items"]]
    assert "Балансы" not in names
    full = client.get(f"/api/registries/{reg['id']}").json()
    card = client.get(f"/api/records/{rid}").json()
    assert card["registry_id"] == reg["id"] and card["title"] == "aitunnel (баланс)"  # «aitunnel» в «Оплатах» уже был
    assert card["data"][str(fid(full, "Заметка"))] == "рабочий ключ"
    assert card["balance"]["balance"] == 312 and card["balance"]["threshold"] == 500 and card["balance"]["key_hint"] == "abcd"
    assert len(card["balance"]["readings"]) == 1
    assert client.get(f"/api/records/{mid}").json()["balance"]["provider"] == "manual"  # «вручную» без подключения
    old_ids = {str(x) for x in (f["name"].id, f["balance"].id, f["threshold"].id)}
    for c in db.query(Change).filter(Change.entity == "record", Change.entity_id == str(rid)):
        for snap in (c.before, c.after):
            if isinstance(snap, dict) and isinstance(snap.get("data"), dict):
                assert not old_ids & set(snap["data"])
            if isinstance(snap, dict) and "registry_id" in snap:
                assert snap["registry_id"] == reg["id"]
    fake.set(AIT, body={"balance": 200})
    s = check(client, rid)  # ключ расшифровывается: он привязан к id записи, а id тот же
    assert s["balance"] == 200 and s["state"] == B.STATE_LOW
    assert B.migrate(db) == {"moved": 0, "dropped": False}  # второй запуск — ничего


def test_migrate_creates_payments_and_drops_empty(client, db):
    old = _old_registry(client, db)
    f = {(x.opts or {}).get("sys"): x for x in R.fields_of(db, old.id)}
    R.create_record(db, R.S.ME, old.id, {f["name"].id: "kie"})
    db.commit()
    out = B.migrate(db)
    db.commit()
    names = [x["name"] for x in client.get("/api/registries").json()["items"]]
    assert out["moved"] == 1 and names == ["Оплаты"]
    old2 = _old_registry(client, db)  # пустой «Балансы» — просто удаляется
    assert B.migrate(db)["moved"] == 0
    db.commit()
    db.expire_all()
    assert db.get(R.Registry, old2.id) is None


def test_topups_in_payment_history(client, db, fake):
    fake.set(AIT, body={"balance": 45})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY, threshold=500)
    fake.set(AIT, body={"balance": 44})
    check(client, s["record_id"])  # расход — не пополнение
    fake.set(AIT, body={"balance": 1044})
    check(client, s["record_id"])
    pays = client.get(f"/api/records/{s['record_id']}").json()["payments"]
    assert [(p["kind"], p["text"], p["amount"]) for p in pays] == [("topup", "пополнено: 44 → 1 044 ₽", "+1 000 ₽")]
    m = svc(client, name="Хостинг", provider="manual", balance=100)
    reg = client.get(f"/api/registries/{client.get('/api/balances').json()['registry_id']}").json()
    client.patch(f"/api/records/{m['record_id']}", json={"values": {str(fid(reg, 'Баланс')): 600}})
    pays = client.get(f"/api/records/{m['record_id']}").json()["payments"]
    assert pays[0]["text"] == "пополнено: 100 → 600 ₽"
    # общая «История оплат»: пополнения сервисов только с балансом; у сервиса с платежом те же деньги — это «Оплачено»
    url = f"/api/registries/{reg['id']}/payments"
    log = client.get(url).json()["items"]
    assert [(x["title"], x["kind"], x["sum"]) for x in log] == [("Хостинг", "topup", 500), ("aitunnel", "topup", 1000)]
    client.patch(f"/api/records/{m['record_id']}", json={"values": {str(fid(reg, "Сумма")): 600}})
    client.post(f"/api/records/{m['record_id']}/paid")
    log = client.get(url).json()["items"]
    assert [(x["title"], x.get("kind"), x["sum"]) for x in log] == [("Хостинг", None, 600), ("aitunnel", "topup", 1000)]


def test_balance_only_service_gets_no_pay_task(client, db, fake, today):
    s = svc(client, name="kie", provider="kie")
    reg = client.get(f"/api/registries/{client.get('/api/balances').json()['registry_id']}").json()
    rec = client.get(f"/api/records/{s['record_id']}").json()
    assert not rec["data"].get(str(fid(reg, "Сумма"))) and not rec["data"].get(str(fid(reg, "Следующий платёж")))
    assert R.tick(db) == {"notices": 0, "tasks": 0}
    assert reg["summary"]["next"] is None and reg["summary"]["month"] == 0


def test_unfollow_removes_key_and_values(client, db, fake):
    fake.set(AIT, body={"balance": 100})
    s = svc(client, name="aitunnel", provider="aitunnel", key=KEY, threshold=500)
    rid = s["record_id"]
    assert client.delete(f"/api/records/{rid}/balance").status_code == 200
    db.expire_all()
    assert db.get(ServiceSource, rid) is None and not db.query(BalanceReading).filter_by(record_id=rid).count()
    card = client.get(f"/api/records/{rid}").json()
    assert card["balance"] is None and card["title"] == "aitunnel"
    reg = client.get(f"/api/registries/{card['registry_id']}").json()
    sys_ids = {str(f["id"]) for f in reg["fields"] if f["opts"].get("sys")}
    assert not sys_ids & set(card["data"]) and reg["summary"]["low"]["followed"] == 0
    assert client.get("/api/balances").json()["items"] == []
    assert client.post(f"/api/balances/{rid}/check").status_code == 400
    assert alerts(db)[0].state != "done"  # задача «Пополнить» остаётся
