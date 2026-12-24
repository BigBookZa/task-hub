"""Защитный слой и вход: имя сервера, чужие страницы, заголовки, размеры тел, настройки, пароль + код, блокировка."""
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from conftest import make_cfg


# ---------- имя сервера, чужие страницы, заголовки ----------

def test_unknown_host_rejected(client):
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400
    assert client.get("/api/health", headers={"host": "evil.example:8780"}).status_code == 400
    assert client.get("/", headers={"host": "127.0.0.1.evil.example"}).status_code == 400
    assert client.get("/api/health", headers={"host": "127.0.0.1:8780"}).status_code == 200
    assert client.get("/api/health", headers={"host": "localhost"}).status_code == 200


def test_allowed_hosts_from_config(tmp_path):
    from taskhub.app import create_app

    app = create_app(replace(make_cfg(tmp_path), allowed_hosts=("task.example.org",)))
    with TestClient(app) as c:
        assert c.get("/api/health", headers={"host": "task.example.org"}).status_code == 200
        assert c.get("/api/health", headers={"host": "other.example.org"}).status_code == 400


def test_cross_site_writes_rejected(client):
    body = {"title": "csrf"}
    assert client.post("/api/tasks", json=body, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/tasks", json=body, headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert client.post("/api/tasks", json=body, headers={"sec-fetch-site": "same-site"}).status_code == 403
    assert client.post("/api/tasks", json=body, headers={"origin": "null"}).status_code == 403
    assert client.post("/api/tasks", content=b"", headers={"origin": "http://127.0.0.1:9999"}).status_code == 403
    # своя страница и скрипт без Origin — проходят
    assert client.post("/api/tasks", json=body, headers={"origin": "http://testserver",
                                                         "sec-fetch-site": "same-origin"}).status_code == 200
    assert client.post("/api/tasks", json=body).status_code == 200
    # чтение не трогаем
    assert client.get("/api/tasks", headers={"sec-fetch-site": "cross-site"}).status_code == 200


def test_security_headers(client):
    for url in ("/api/health", "/", "/api/tasks"):
        h = client.get(url).headers
        assert "frame-ancestors 'none'" in h["content-security-policy"]
        assert "script-src 'self'" in h["content-security-policy"]
        assert h["x-content-type-options"] == "nosniff"
        assert h["x-frame-options"] == "DENY"
        assert h["referrer-policy"] == "same-origin"
    assert client.get("/api/tasks").headers["cache-control"] == "no-store"


def test_docs_hidden_outside_dev(tmp_path):
    from taskhub.app import create_app

    with TestClient(create_app(make_cfg(tmp_path, dev=False))) as c:
        assert c.get("/api/docs").status_code == 404
        assert c.get("/api/openapi.json").status_code == 404
        assert c.get("/docs").status_code != 200 or "swagger" not in c.get("/docs").text.lower()


def test_body_limits(client):
    big = b'{"title": "' + b"x" * (2 * 1024 * 1024 + 10) + b'"}'
    assert client.post("/api/tasks", content=big, headers={"content-type": "application/json"}).status_code == 413

    def chunks():  # без Content-Length: считается по ходу
        for _ in range(40):
            yield b"x" * 65536
    assert client.post("/api/tasks", content=chunks(), headers={"content-type": "application/json"}).status_code == 413
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * (11 * 1024 * 1024)
    assert client.post("/api/kb/files", content=png).status_code == 413


def test_kb_files_not_public_cache(client):
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 100
    path = client.post("/api/kb/files", content=png, headers={"x-file-name": "a.png"}).json()["path"]
    r = client.get("/" + path)
    assert r.status_code == 200 and r.headers["cache-control"].startswith("private")


# ---------- настройки ----------

@pytest.mark.parametrize("k,v", [("carry_at", "zz"), ("carry_at", "25:00"), ("parts", {"morning": ["8", "9"]}),
                                 ("quiet", "всегда"), ("pay_remind_days", "3"), ("pay_remind_days", 999),
                                 ("hermes_bulk_limit", 0), ("hermes_delete", "never"), ("tone", "злой"),
                                 ("digest_morning_on", "да"), ("warmup_part", "ночь")])
def test_settings_validated(client, k, v):
    r = client.patch("/api/settings", json={k: v})
    assert r.status_code == 400, (k, v, r.text)


def test_bad_stored_setting_does_not_break_start(tmp_path):
    from taskhub.app import create_app
    from taskhub.models import Setting

    cfg = replace(make_cfg(tmp_path), scheduler=True)
    app = create_app(cfg)
    with app.state.sessionmaker() as db:
        db.add(Setting(key="carry_at", value="zz"))
        db.commit()
    app2 = create_app(cfg)
    with TestClient(app2) as c:  # планировщик читает carry_at при старте
        assert c.get("/api/settings").json()["carry_at"] == "00:00"


def test_registry_url_only_http(client):
    reg = client.post("/api/registries", json={"name": "Сайты", "fields": [{"name": "Имя", "kind": "text"},
                                                                         {"name": "Адрес", "kind": "url"}]}).json()
    fields = {f["name"]: f["id"] for f in client.get(f"/api/registries/{reg['id']}").json()["fields"]}
    url = fields["Адрес"]

    def put(v):
        return client.post(f"/api/registries/{reg['id']}/records", json={"values": {str(fields["Имя"]): "x", str(url): v}})

    assert put("javascript:alert(1)").status_code == 400
    assert put("data:text/html,x").status_code == 400
    assert put("file:///etc/passwd").status_code == 400
    ok = put("site.ru:8080/path")
    assert ok.status_code == 200, ok.text
    assert put("https://site.ru").status_code == 200


# ---------- вход ----------

class Clock:
    def __init__(self):
        import time

        self.t = time.time()

    def __call__(self):
        return self.t


@pytest.fixture
def secure(tmp_path, monkeypatch):
    """Task Hub в режиме «вход обязателен»; часы TOTP — управляемые (каждый код — новый шаг)."""
    from taskhub import auth
    from taskhub.app import create_app

    clk = Clock()
    monkeypatch.setattr(auth.time, "time", clk)
    app = create_app(replace(make_cfg(tmp_path), auth_mode="required"))
    with TestClient(app, base_url="http://testserver") as c:
        yield app, c, clk


def code(secret, clk, ahead=0):
    from taskhub.auth import totp

    clk.t += 30  # новый шаг: повтор прежнего кода не принимается
    return totp(secret, int(clk.t // 30) + ahead)


def setup(app, c, clk, pw="correct horse 1"):
    from taskhub.auth import create_setup_link

    with app.state.sessionmaker() as db:
        tok = create_setup_link(db)
        db.commit()
    st = c.post("/api/auth/setup/start", json={"token": tok}).json()
    assert st["qr"].startswith("data:image/svg+xml") and st["uri"].startswith("otpauth://totp/")
    r = c.post("/api/auth/setup/finish", json={"token": tok, "password": pw, "code": code(st["secret"], clk)})
    assert r.status_code == 200, r.text
    return st["secret"], tok


def test_required_mode_closes_api(secure):
    app, c, clk = secure
    assert c.get("/api/health").status_code == 200
    r = c.get("/api/day")
    assert r.status_code == 401 and r.json()["login"] is True
    assert c.get("/files/x.png").status_code == 401
    assert c.post("/api/tasks", json={"title": "x"}).status_code == 401
    assert c.get("/api/auth/status").json() == {"required": True, "configured": False, "logged_in": False,
                                                 "trusted_device": False}
    # оболочка страницы без данных открывается — на ней форма входа
    assert c.get("/").status_code in (200, 404)


def test_setup_login_device_lockout(secure, tmp_path):
    app, c, clk = secure
    secret, tok = setup(app, c, clk)
    # после настройки — вошли, cookie правильные
    assert c.get("/api/day").status_code == 200
    # ссылка одноразовая
    assert c.post("/api/auth/setup/start", json={"token": tok}).status_code == 404

    # новое устройство: без кода не войти, даже с верным паролем
    other = TestClient(app, base_url="http://testserver")  # второе устройство: свои cookie, без второго запуска
    assert other.post("/api/auth/login", json={"password": "correct horse 1"}).status_code == 401
    r = other.post("/api/auth/login", json={"password": "correct horse 1", "code": code(secret, clk)})
    assert r.status_code == 200
    sc = r.headers.get_list("set-cookie")
    sess = next(x for x in sc if x.startswith("th_s="))
    assert "HttpOnly" in sess and "SameSite=strict" in sess.replace("Strict", "strict") and "Max-Age=2592000" in sess
    assert any(x.startswith("th_d=") for x in sc)
    assert other.get("/api/day").status_code == 200
    # выход — сессия больше не действует, а устройство доверенное: дальше хватает пароля
    other.post("/api/auth/logout")
    assert other.get("/api/day").status_code == 401
    assert other.get("/api/auth/status").json()["trusted_device"] is True
    assert other.post("/api/auth/login", json={"password": "correct horse 1"}).status_code == 200

    # блокировка: 5 неудач с адреса — дальше 429 даже с верными данными
    bad = TestClient(app, base_url="http://testserver")
    codes = [bad.post("/api/auth/login", json={"password": f"wrong {k}", "code": "000000"}).status_code
             for k in range(5)]
    assert codes[:4] == [401] * 4 and codes[4] == 429
    r = bad.post("/api/auth/login", json={"password": "correct horse 1", "code": code(secret, clk)})
    assert r.status_code == 429 and "мин" in r.json()["error"]


def test_password_hash_only_and_devices(secure):
    app, c, clk = secure
    secret, _ = setup(app, c, clk, pw="another secret 9")
    from taskhub.auth import AuthUser

    with app.state.sessionmaker() as db:
        u = db.get(AuthUser, 1)
        assert "another secret 9" not in u.password_hash and u.password_hash.startswith("scrypt$")
    devs = c.get("/api/auth/devices").json()["devices"]
    assert len(devs) == 1 and devs[0]["current"]
    # смена пароля: нужен текущий пароль и код
    assert c.post("/api/auth/password", json={"current": "wrong", "new": "brand new pass 1",
                                              "code": code(secret, clk)}).status_code == 401
    assert c.post("/api/auth/password", json={"current": "another secret 9", "new": "short",
                                              "code": code(secret, clk)}).status_code == 400
    assert c.post("/api/auth/password", json={"current": "another secret 9", "new": "brand new pass 1",
                                              "code": code(secret, clk)}).status_code == 200
    other = TestClient(app, base_url="http://testserver")  # второе устройство: свои cookie, без второго запуска
    assert other.post("/api/auth/login", json={"password": "another secret 9", "code": code(secret, clk)}).status_code == 401
    assert other.post("/api/auth/login", json={"password": "brand new pass 1", "code": code(secret, clk)}).status_code == 200
    assert len(c.get("/api/auth/devices").json()["devices"]) == 2
    # «Выйти везде» с первого устройства — второе выкинуто и забыто
    assert c.post("/api/auth/logout-all").status_code == 200
    assert other.get("/api/day").status_code == 401
    assert other.get("/api/auth/status").json()["trusted_device"] is False
    assert c.get("/api/day").status_code == 200


def test_auto_mode_without_password_stays_open(client):
    st = client.get("/api/auth/status").json()
    assert st["required"] is False and st["configured"] is False
    assert client.get("/api/day").status_code == 200


def test_totp_matches_rfc6238():
    from taskhub.auth import totp

    # RFC 6238, приложение B: ключ «12345678901234567890», SHA1, 8 знаков → последние 6
    import base64

    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp(secret, 59 // 30) == "287082"
    assert totp(secret, 1111111109 // 30) == "081804"
    assert totp(secret, 1234567890 // 30) == "005924"


def test_ext_token_separate(tmp_path):
    from taskhub.app import create_app

    app = create_app(replace(make_cfg(tmp_path), ext_token="ext-secret"))
    with TestClient(app) as c:
        body = {"registry": "нет такого", "values": {}}
        assert c.post("/api/ext/records", json=body, headers={"authorization": "Bearer test-token"}).status_code == 401
        assert c.post("/api/ext/records", json=body, headers={"authorization": "Bearer ext-secret"}).status_code != 401


def test_stop_rejects_strange_job_ids():
    from taskhub.hermes_routes import SAFE_ID

    assert SAFE_ID.fullmatch("run_abc-123")
    for bad in ("../admin", "a/b", "x?y=1", "", "a" * 200):
        assert not SAFE_ID.fullmatch(bad)
