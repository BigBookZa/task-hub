"""Вход в Task Hub: пароль (хранится только хэш scrypt), сессия 30 дней в cookie HttpOnly + SameSite=Strict,
с нового устройства — ещё код из приложения (TOTP, RFC 6238). Неудачи считаются по адресу: 5 подряд — адрес ждёт
15 минут; 20 за час со всех адресов — новые устройства ждут час (доверенные входят по паролю).

Режим (TASKHUB_AUTH): auto — вход нужен, когда пароль задан (на этом ПК без пароля всё как раньше); required —
нужен всегда (сервер в интернете): пока пароля нет, работает только одноразовая ссылка настройки.
Ссылку даёт командная строка: python -m taskhub.auth link --base https://task.example.com
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from datetime import datetime, timedelta
from urllib.parse import quote

from fastapi import Body, FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import DateTime, ForeignKey, Integer, String, delete, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from .db import Base, use_autoincrement
from .models import utcnow

SESSION_COOKIE, DEVICE_COOKIE = "th_s", "th_d"
SESSION_DAYS, DEVICE_DAYS = 30, 400
SETUP_MINUTES = 30
IP_FAILS, IP_LOCK = 5, timedelta(minutes=15)
ALL_FAILS, ALL_WINDOW, ALL_LOCK = 20, timedelta(hours=1), timedelta(hours=1)
MIN_PASSWORD = 10
ISSUER = "Task Hub"


class AuthUser(Base):
    """Единственный пользователь (id=1): хэш пароля, секрет TOTP, последний принятый шаг кода (повтор не пройдёт)."""

    __tablename__ = "auth_user"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    password_hash: Mapped[str] = mapped_column(String(300))
    totp_secret: Mapped[str] = mapped_column(String(64))
    totp_last: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthSetup(Base):
    """Одноразовая ссылка настройки входа: хранится хэш, секрет TOTP выдаётся при первом открытии."""

    __tablename__ = "auth_setup"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    totp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)


class AuthDevice(Base):
    """Доверенное устройство: с него вход по паролю без кода."""

    __tablename__ = "auth_device"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    label: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthSession(Base):
    __tablename__ = "auth_session"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    device_id: Mapped[int | None] = mapped_column(ForeignKey("auth_device.id", ondelete="CASCADE"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    last_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    ip: Mapped[str] = mapped_column(String(64), default="")


class AuthFail(Base):
    """Счётчик неудач: key — «ip:<адрес>» или «*» (все адреса)."""

    __tablename__ = "auth_fail"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)
    first_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


use_autoincrement()  # как у остальных таблиц: иначе пересборка при каждом запуске

AUTH_TABLES = ("auth_user", "auth_setup", "auth_device", "auth_session", "auth_fail")


# ---------- пароль и код ----------

def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    n, r, p = 2 ** 15, 8, 1
    h = hashlib.scrypt(pw.encode(), salt=salt, n=n, r=r, p=p, maxmem=2 ** 26, dklen=32)
    return f"scrypt${n}${r}${p}${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"


def check_password(pw: str, stored: str) -> bool:
    try:
        kind, n, r, p, salt, h = stored.split("$")
        got = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), maxmem=2 ** 26,
                             dklen=32)
    except (ValueError, TypeError):
        return False
    return kind == "scrypt" and hmac.compare_digest(got, base64.b64decode(h))


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _key(secret: str) -> bytes:
    return base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)


def totp(secret: str, step: int) -> str:
    h = hmac.new(_key(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    o = h[-1] & 15
    return f"{(struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def verify_code(secret: str, code: str, last: int = 0, now: float | None = None) -> int | None:
    """Шаг (30 с), которому соответствует код, ±1 шаг на расхождение часов; уже принятый шаг повторно не проходит."""
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(code) != 6:
        return None
    cur = int((time.time() if now is None else now) // 30)
    for step in (cur - 1, cur, cur + 1):
        if step > last and hmac.compare_digest(totp(secret, step), code):
            return step
    return None


def otpauth_uri(secret: str, account: str = "Task Hub") -> str:
    return (f"otpauth://totp/{quote(ISSUER)}:{quote(account)}?secret={secret}&issuer={quote(ISSUER)}"
            "&algorithm=SHA1&digits=6&period=30")


def qr_data_uri(text: str) -> str:
    """QR-картинка для приложения кодов: data:image/svg+xml (белый фон — читается и в тёмной теме)."""
    import segno

    return segno.make(text, error="m").svg_data_uri(scale=5, border=2, light="#fff")


def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------- состояние ----------

def user(db: Session) -> AuthUser | None:
    return db.get(AuthUser, 1)


def create_setup_link(db: Session, minutes: int = SETUP_MINUTES) -> str:
    """Новая одноразовая ссылка; прежние ссылки гаснут. Возвращает токен (в адрес — после #, в журналы не попадает)."""
    db.execute(delete(AuthSetup))
    token = secrets.token_urlsafe(32)
    db.add(AuthSetup(token_hash=_h(token), expires_at=utcnow() + timedelta(minutes=minutes)))
    db.flush()
    return token


def _setup_row(db: Session, token: str) -> AuthSetup | None:
    row = db.get(AuthSetup, _h(token or ""))
    if row is None or row.expires_at < utcnow():
        return None
    return row


class Auth:
    """Проверка cookie для защитного слоя и маршруты /api/auth/*."""

    def __init__(self, SM, cfg):
        self.SM, self.cfg = SM, cfg
        with SM() as db:
            self._has_user = user(db) is not None

    @property
    def required(self) -> bool:
        return self.cfg.auth_mode == "required" or (self.cfg.auth_mode == "auto" and self._has_user)

    def refresh(self, db: Session) -> None:
        self._has_user = user(db) is not None

    def session_ok(self, cookie_header: str) -> bool:
        token = _cookie(cookie_header, SESSION_COOKIE)
        if not token:
            return False
        with self.SM() as db:
            s = db.scalar(select(AuthSession).where(AuthSession.token_hash == _h(token)))
            if s is None or s.expires_at < utcnow() or user(db) is None:
                return False
            if utcnow() - s.last_seen > timedelta(minutes=10):
                s.last_seen = utcnow()
                db.commit()
            return True

    # ---------- вход ----------

    def _locked(self, db: Session, ip: str, trusted: bool) -> int:
        """Сколько минут ждать (0 — можно)."""
        now = utcnow()
        for key in (f"ip:{ip}",) + (() if trusted else ("*",)):
            f = db.get(AuthFail, key)
            if f and f.locked_until and f.locked_until > now:
                return max(1, int((f.locked_until - now).total_seconds() // 60) + 1)
        return 0

    def _fail(self, db: Session, ip: str) -> None:
        now = utcnow()
        for key, limit, window, lock in ((f"ip:{ip}", IP_FAILS, IP_LOCK, IP_LOCK), ("*", ALL_FAILS, ALL_WINDOW, ALL_LOCK)):
            f = db.get(AuthFail, key)
            if f is None:
                f = AuthFail(key=key, count=0, first_at=now)
                db.add(f)
            if now - f.first_at > window or (f.locked_until and f.locked_until <= now):
                f.count, f.first_at, f.locked_until = 0, now, None
            f.count += 1
            if f.count >= limit:
                f.locked_until = now + lock
        db.commit()

    def _device(self, db: Session, request: Request) -> AuthDevice | None:
        tok = request.cookies.get(DEVICE_COOKIE)
        return db.scalar(select(AuthDevice).where(AuthDevice.token_hash == _h(tok))) if tok else None

    def _secure(self, request: Request) -> bool:
        return request.url.scheme == "https" or self.cfg.public_url.startswith("https://")

    def _login(self, db: Session, request: Request, resp: JSONResponse, device: AuthDevice | None) -> None:
        if device is None:
            dtok = secrets.token_urlsafe(32)
            ua = request.headers.get("user-agent", "")
            device = AuthDevice(token_hash=_h(dtok), label=_ua_label(ua))
            db.add(device)
            db.flush()
            resp.set_cookie(DEVICE_COOKIE, dtok, max_age=DEVICE_DAYS * 86400, httponly=True, samesite="strict",
                            secure=self._secure(request), path="/")
        device.last_seen = utcnow()
        stok = secrets.token_urlsafe(32)
        db.add(AuthSession(token_hash=_h(stok), device_id=device.id, expires_at=utcnow() + timedelta(days=SESSION_DAYS),
                           ip=_ip(request)))
        db.execute(delete(AuthSession).where(AuthSession.expires_at < utcnow()))
        resp.set_cookie(SESSION_COOKIE, stok, max_age=SESSION_DAYS * 86400, httponly=True, samesite="strict",
                        secure=self._secure(request), path="/")

    def _current(self, db: Session, request: Request) -> AuthSession | None:
        tok = request.cookies.get(SESSION_COOKIE)
        s = db.scalar(select(AuthSession).where(AuthSession.token_hash == _h(tok))) if tok else None
        return s if s and s.expires_at >= utcnow() else None

    def register(self, app: FastAPI) -> None:
        SM = self.SM

        def err(msg: str, status: int = 400, **extra) -> JSONResponse:
            return JSONResponse({"error": msg, **extra}, status_code=status)

        @app.get("/api/auth/status")
        def auth_status(request: Request):
            with SM() as db:
                u = user(db)
                s = self._current(db, request) if u else None
                return {"required": self.required, "configured": u is not None, "logged_in": s is not None,
                        "trusted_device": self._device(db, request) is not None if u else False}

        @app.post("/api/auth/login")
        def auth_login(request: Request, body: dict = Body(...)):
            ip = _ip(request)
            with SM() as db:
                u = user(db)
                if u is None:
                    return err("Вход ещё не настроен — нужна ссылка настройки", 409)
                device = self._device(db, request)
                wait = self._locked(db, ip, device is not None)
                if wait:
                    return err(f"Слишком много неудачных попыток. Попробуйте через {wait} мин.", 429, wait_min=wait)
                pw_ok = check_password(str(body.get("password") or ""), u.password_hash)
                step = None
                if pw_ok and device is None:
                    step = verify_code(u.totp_secret, str(body.get("code") or ""), u.totp_last)
                if not pw_ok or (device is None and step is None):
                    self._fail(db, ip)
                    wait = self._locked(db, ip, device is not None)
                    if wait:
                        return err(f"Слишком много неудачных попыток. Попробуйте через {wait} мин.", 429, wait_min=wait)
                    return err("Неверный пароль или код" if device is None else "Неверный пароль", 401)
                if step is not None:
                    u.totp_last = step
                db.execute(delete(AuthFail).where(AuthFail.key == f"ip:{ip}"))
                resp = JSONResponse({"ok": True})
                self._login(db, request, resp, device)
                db.commit()
                return resp

        @app.post("/api/auth/logout")
        def auth_logout(request: Request):
            with SM() as db:
                s = self._current(db, request)
                if s:
                    db.delete(s)
                    db.commit()
            resp = JSONResponse({"ok": True})
            resp.delete_cookie(SESSION_COOKIE, path="/")
            return resp

        @app.post("/api/auth/setup/start")
        def setup_start(body: dict = Body(...)):
            with SM() as db:
                row = _setup_row(db, str(body.get("token") or ""))
                if row is None:
                    return err("Ссылка настройки недействительна или устарела — попросите новую", 404)
                if not row.totp_secret:
                    row.totp_secret = new_secret()
                    db.commit()
                uri = otpauth_uri(row.totp_secret)
                return {"secret": row.totp_secret, "uri": uri, "qr": qr_data_uri(uri), "min_password": MIN_PASSWORD,
                        "replaces": user(db) is not None}

        @app.post("/api/auth/setup/finish")
        def setup_finish(request: Request, body: dict = Body(...)):
            ip = _ip(request)
            with SM() as db:
                if self._locked(db, ip, False):
                    return err("Слишком много неудачных попыток. Подождите 15 минут.", 429)
                row = _setup_row(db, str(body.get("token") or ""))
                if row is None or not row.totp_secret:
                    return err("Ссылка настройки недействительна или устарела — попросите новую", 404)
                pw = str(body.get("password") or "")
                if len(pw) < MIN_PASSWORD:
                    return err(f"Пароль — не короче {MIN_PASSWORD} знаков")
                step = verify_code(row.totp_secret, str(body.get("code") or ""))
                if step is None:
                    self._fail(db, ip)
                    return err("Код не подошёл — проверьте время на телефоне и введите новый код", 401)
                u = user(db)
                if u is None:
                    u = AuthUser(id=1, password_hash="", totp_secret="")
                    db.add(u)
                u.password_hash, u.totp_secret, u.totp_last, u.updated_at = hash_password(pw), row.totp_secret, step, utcnow()
                # новая настройка — прежние устройства и сессии не действуют
                db.execute(delete(AuthSession))
                db.execute(delete(AuthDevice))
                db.execute(delete(AuthSetup))
                db.flush()
                resp = JSONResponse({"ok": True})
                self._login(db, request, resp, None)
                db.commit()
                self.refresh(db)
                return resp

        # ---------- «Настройки → Вход» (только после входа: путь закрыт защитным слоем) ----------

        @app.get("/api/auth/devices")
        def devices(request: Request):
            with SM() as db:
                cur = self._current(db, request)
                rows = db.scalars(select(AuthDevice).order_by(AuthDevice.last_seen.desc())).all()
                return {"configured": user(db) is not None, "required": self.required,
                        "devices": [{"id": d.id, "label": d.label or "Устройство", "created_at": _iso(d.created_at),
                                     "last_seen": _iso(d.last_seen), "current": bool(cur and cur.device_id == d.id)}
                                    for d in rows]}

        @app.delete("/api/auth/devices/{device_id}")
        def device_forget(device_id: int, request: Request):
            with SM() as db:
                d = db.get(AuthDevice, device_id)
                if d is None:
                    return err("Устройство не найдено", 404)
                cur = self._current(db, request)
                db.execute(delete(AuthSession).where(AuthSession.device_id == device_id))
                db.delete(d)
                db.commit()
                resp = JSONResponse({"ok": True, "self": bool(cur and cur.device_id == device_id)})
                if cur and cur.device_id == device_id:
                    resp.delete_cookie(SESSION_COOKIE, path="/")
                    resp.delete_cookie(DEVICE_COOKIE, path="/")
                return resp

        @app.post("/api/auth/logout-all")
        def logout_all(request: Request):
            """Выйти на всех других устройствах и забыть их: там снова понадобятся пароль и код."""
            with SM() as db:
                cur = self._current(db, request)
                keep = cur.device_id if cur else None
                db.execute(delete(AuthSession).where(AuthSession.id != (cur.id if cur else -1)))
                db.execute(delete(AuthDevice).where(AuthDevice.id != (keep if keep is not None else -1)))
                db.commit()
                return {"ok": True}

        @app.post("/api/auth/password")
        def change_password(request: Request, body: dict = Body(...)):
            ip = _ip(request)
            with SM() as db:
                u = user(db)
                if u is None:
                    return err("Вход не настроен", 409)
                if self._locked(db, ip, False):
                    return err("Слишком много неудачных попыток. Подождите 15 минут.", 429)
                new = str(body.get("new") or "")
                if len(new) < MIN_PASSWORD:
                    return err(f"Новый пароль — не короче {MIN_PASSWORD} знаков")
                step = verify_code(u.totp_secret, str(body.get("code") or ""), u.totp_last)
                if not check_password(str(body.get("current") or ""), u.password_hash) or step is None:
                    self._fail(db, ip)
                    return err("Неверный текущий пароль или код", 401)
                u.password_hash, u.totp_last, u.updated_at = hash_password(new), step, utcnow()
                cur = self._current(db, request)
                db.execute(delete(AuthSession).where(AuthSession.id != (cur.id if cur else -1)))
                db.commit()
                return {"ok": True}


# ---------- мелочи ----------

def _cookie(header: str, name: str) -> str | None:
    for part in (header or "").split(";"):
        k, _, v = part.strip().partition("=")
        if k == name and v:
            return v
    return None


def _ip(request: Request) -> str:
    return (request.client.host if request.client else "") or "?"


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() + "Z" if d else None


def _ua_label(ua: str) -> str:
    os_ = next((n for k, n in (("Windows", "Windows"), ("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"),
                               ("Mac OS", "Mac"), ("Linux", "Linux")) if k in ua), "")
    br = next((n for k, n in (("Edg/", "Edge"), ("YaBrowser", "Яндекс Браузер"), ("OPR/", "Opera"), ("Firefox/", "Firefox"),
                              ("Chrome/", "Chrome"), ("Safari/", "Safari")) if k in ua), "")
    return " · ".join(x for x in (br, os_) if x) or "Устройство"


# ---------- командная строка ----------

def main(argv: list[str] | None = None) -> int:
    import argparse

    from .config import load
    from .db import make_engine, make_sessionmaker

    ap = argparse.ArgumentParser(prog="python -m taskhub.auth", description="Вход в Task Hub")
    sub = ap.add_subparsers(dest="cmd", required=True)
    lk = sub.add_parser("link", help="одноразовая ссылка: задать пароль и код из приложения (или заменить их)")
    lk.add_argument("--base", default="", help="адрес Task Hub, например https://task.example.com")
    lk.add_argument("--minutes", type=int, default=SETUP_MINUTES)
    sub.add_parser("status", help="настроен ли вход, сколько устройств и сессий")
    sub.add_parser("off", help="выключить вход (удалить пароль, устройства и сессии) — только для режима auto")
    a = ap.parse_args(argv)
    cfg = load()
    engine = make_engine(cfg.db_path)
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[t] for t in AUTH_TABLES])
    SM = make_sessionmaker(engine)
    with SM() as db:
        if a.cmd == "link":
            base = (a.base or cfg.public_url or "").rstrip("/")
            if not base:
                print("Укажите --base (адрес Task Hub) или TASKHUB_PUBLIC_URL")
                return 2
            token = create_setup_link(db, a.minutes)
            db.commit()
            print(f"{base}/setup#{token}")
            print(f"Ссылка одноразовая, действует {a.minutes} мин.")
        elif a.cmd == "status":
            u = user(db)
            n_dev = len(db.scalars(select(AuthDevice.id)).all())
            n_ses = len(db.scalars(select(AuthSession.id).where(AuthSession.expires_at >= utcnow())).all())
            print(f"вход: {'настроен' if u else 'не настроен'}; режим: {cfg.auth_mode}; устройств: {n_dev}; сессий: {n_ses}")
        elif a.cmd == "off":
            if cfg.auth_mode == "required":
                print("Режим required: вход выключить нельзя, сделайте новую ссылку (link)")
                return 2
            for t in (AuthSession, AuthDevice, AuthSetup, AuthUser, AuthFail):
                db.execute(delete(t))
            db.commit()
            print("вход выключен")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
