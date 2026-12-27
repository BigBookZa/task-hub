"""Защитный слой перед всем приложением (чистый ASGI — потоки событий через него идут без буфера):

- имя сервера (Host) — только свои: 127.0.0.1, localhost и TASKHUB_ALLOWED_HOSTS; иначе 400 (защита от DNS rebinding);
- изменяющие запросы из браузера — только со своей страницы: Sec-Fetch-Site same-origin/none, Origin = свой адрес;
- вход: при включённом входе /api/* и /files/* — только с cookie сессии (кроме входа, проверки жизни и путей по токену);
- размер тела: JSON до 2 МБ, скриншот до 10 МБ (с запасом на заголовки), сверх — 413;
- потоки событий: не больше 16 одновременно и не дольше часа (браузер переподключится сам);
- заголовки: CSP без чужих источников и без встраивания во фреймы, nosniff, Referrer-Policy, no-store у /api/*.
"""
from __future__ import annotations

import hmac
import json
from urllib.parse import urlsplit

import anyio

from .history import DID

SAFE = {"GET", "HEAD", "OPTIONS"}
# пути со своим токеном (Bearer): их зовут скрипты и Гермес, не браузер — без cookie и без Origin
TOKEN_PATHS = ("/mcp", "/api/hermes/events", "/api/ext/records")
# без входа: оболочка страницы, проверка жизни, сам вход
OPEN_API = ("/api/health", "/api/auth/status", "/api/auth/login", "/api/auth/logout", "/api/auth/setup/start",
            "/api/auth/setup/finish")
BODY_LIMIT = 2 * 1024 * 1024
UPLOAD_PATH, UPLOAD_LIMIT = "/api/kb/files", 10 * 1024 * 1024 + 64 * 1024
IMPORT_LIMIT = 8 * 1024 * 1024  # импорт таблицы в реестр
STREAM_PATHS = ("/api/hermes/stream", "/api/chat/stream")
STREAMS_MAX = 16

CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; "
       "frame-ancestors 'none'")
HEADERS = [
    (b"content-security-policy", CSP.encode()),
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"same-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=(), payment=()"),
    (b"cross-origin-opener-policy", b"same-origin"),
]


def host_name(host: str) -> str:
    host = (host or "").strip().lower()
    if host.startswith("["):  # [::1]:8780
        return host[1:].split("]", 1)[0]
    return host.rsplit(":", 1)[0] if host.count(":") == 1 else host


def allowed_hosts(extra: tuple[str, ...]) -> set[str]:
    return {"127.0.0.1", "localhost", "::1", "testserver", *(host_name(h) for h in extra if h)}


async def _reply(send, status: int, msg: str, extra: dict | None = None) -> None:
    body = json.dumps({"error": msg, **(extra or {})}, ensure_ascii=False).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json; charset=utf-8"),
                            (b"content-length", str(len(body)).encode()), *HEADERS]})
    await send({"type": "http.response.body", "body": body})


class Guard:
    def __init__(self, app, hosts: set[str], auth=None, rev=None):
        self.app, self.hosts, self.auth, self.rev = app, hosts, auth, rev
        self.streams = 0

    def needs_login(self, path: str) -> bool:
        if self.auth is None or not self.auth.required:
            return False
        if path.startswith(TOKEN_PATHS) or path in OPEN_API:
            return False
        return path.startswith("/api/") or path.startswith("/files/")

    def admin(self, got: str) -> bool:
        """Служебный токен команд установки (TASKHUB_ADMIN_TOKEN) — вместо входа; без него не действует."""
        tok = getattr(self.auth.cfg, "admin_token", "") if self.auth else ""
        return bool(tok) and hmac.compare_digest(got.encode(), f"Bearer {tok}".encode())

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        host = headers.get("host", "")
        if host_name(host) not in self.hosts:
            return await _reply(send, 400, "Неизвестное имя сервера")
        method, path = scope["method"], scope["path"]

        if method not in SAFE and not path.startswith(TOKEN_PATHS):
            site = headers.get("sec-fetch-site")
            if site and site not in ("same-origin", "none"):
                return await _reply(send, 403, "Запрос с чужой страницы отклонён")
            origin = headers.get("origin")
            if origin is not None:
                o = urlsplit(origin) if origin != "null" else None
                if o is None or o.netloc.lower() != host.lower():
                    return await _reply(send, 403, "Запрос с чужой страницы отклонён")

        limit = UPLOAD_LIMIT if path == UPLOAD_PATH else IMPORT_LIMIT if path.endswith("/import") or path.endswith(
            "/import/preview") else BODY_LIMIT
        cl = headers.get("content-length", "")
        if cl.isdigit() and int(cl) > limit:
            return await _reply(send, 413, "Слишком большой запрос")

        if self.needs_login(path) and not self.admin(headers.get("authorization", "")):
            ok = await anyio.to_thread.run_sync(self.auth.session_ok, headers.get("cookie", ""))
            if not ok:
                return await _reply(send, 401, "Нужно войти", {"login": True})

        stream = path in STREAM_PATHS
        if stream:
            if self.streams >= STREAMS_MAX:
                return await _reply(send, 429, "Слишком много открытых окон Task Hub")
            self.streams += 1

        got = 0
        started = refused = False

        async def recv():
            # тело больше лимита без Content-Length: сразу 413, приложению — «клиент ушёл» (его ответ отбрасывается)
            nonlocal got, refused
            msg = await receive()
            if msg["type"] == "http.request":
                got += len(msg.get("body", b""))
                if got > limit:
                    if not started and not refused:
                        refused = True
                        await _reply(send, 413, "Слишком большой запрос")
                    return {"type": "http.disconnect"}
            return msg

        api = path.startswith("/api/")
        did: list[str] = []
        if api and method not in SAFE:
            DID.set(did)

        async def snd(msg):
            nonlocal started
            if refused:
                return
            if msg["type"] == "http.response.start":
                started = True
                hs = [(k, v) for k, v in msg.get("headers", []) if k.lower() not in {h for h, _ in HEADERS}]
                hs += HEADERS
                if api and not any(k.lower() == b"cache-control" for k, _ in hs):
                    hs.append((b"cache-control", b"no-store"))
                if api and self.rev and method not in SAFE:  # своя правка: страница её уже учла (frontend/src/live.ts)
                    hs.append((b"x-th-rev", str(self.rev.n).encode()))
                    if did:
                        hs.append((b"x-th-did", did[-1].encode()))
                msg = {**msg, "headers": hs}
            await send(msg)

        try:
            if stream:
                with anyio.move_on_after(3600) as cs:
                    await self.app(scope, recv, snd)
                if cs.cancelled_caught and started:
                    try:
                        await send({"type": "http.response.body", "body": b"", "more_body": False})
                    except Exception:  # соединение уже закрыто
                        pass
            else:
                await self.app(scope, recv, snd)
        except Exception:
            if refused:  # приложение упало на оборванном теле — ответ 413 уже ушёл
                return
            raise
        finally:
            if stream:
                self.streams -= 1
