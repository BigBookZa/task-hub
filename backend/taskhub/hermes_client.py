"""HTTP-клиент Hermes 1.0.8: API-сервер (сессии чата, ходы, задания по расписанию) и webhook без модели.

Адреса и ключи — из .env Task Hub (TASKHUB_HERMES_URL/KEY, TASKHUB_HERMES_WEBHOOK_URL/SECRET). Без них клиент
«не настроен», и Task Hub работает дальше без чата и уведомлений.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import ssl
import time
from collections.abc import AsyncIterator
from functools import lru_cache

import httpx

PINNED_VERSION = "1.0.8"


@lru_cache(maxsize=1)
def tls() -> ssl.SSLContext:
    """Корневые сертификаты — один раз на процесс. Сам httpx читает их на каждый вызов, даже для адреса без шифрования:
    0,1–0,3 с процессора, а в stream() на это время останавливался весь Task Hub."""
    return httpx.create_ssl_context()


class HermesError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.message = message
        self.status = status


def _err(r: httpx.Response) -> HermesError:
    try:
        body = r.json()
        msg = body.get("error") or body.get("message") or body
        if isinstance(msg, dict):
            msg = msg.get("message") or json.dumps(msg, ensure_ascii=False)
    except Exception:
        msg = r.text[:200]
    return HermesError(f"Hermes ответил {r.status_code}: {str(msg)[:200]}", r.status_code)


class Hermes:
    def __init__(self, url: str, key: str, webhook_url: str = "", webhook_secret: str = ""):
        self.url = url.rstrip("/")
        self.key = key
        self.webhook_url = webhook_url
        self.webhook_secret = webhook_secret

    @property
    def configured(self) -> bool:
        return bool(self.url and self.key)

    @property
    def can_notify(self) -> bool:
        return bool(self.webhook_url and self.webhook_secret)

    def _h(self) -> dict:
        return {"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"}

    def _need(self):
        if not self.configured:
            raise HermesError("Гермес не настроен: нет TASKHUB_HERMES_URL или TASKHUB_HERMES_KEY")

    # ---------- синхронно (потоки планировщика и обычные запросы) ----------

    def call(self, method: str, path: str, body: dict | None = None, timeout: float = 10) -> dict:
        self._need()
        try:
            r = httpx.request(method, self.url + path, headers=self._h(), json=body, timeout=timeout,
                              verify=tls())
        except httpx.HTTPError as e:
            raise HermesError(f"Гермес не отвечает ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise _err(r)
        return r.json() if r.content else {}

    def health(self) -> dict:
        """{status, version} — /health не требует сессии; проверяем и ключ — через /v1/capabilities."""
        h = self.call("GET", "/health", timeout=5)
        self.call("GET", "/v1/capabilities", timeout=5)
        return h

    def ensure_session(self, session_id: str, title: str) -> None:
        self._need()
        try:
            r = httpx.post(self.url + "/api/sessions", headers=self._h(), json={"id": session_id, "title": title[:120]},
                           timeout=10, verify=tls())
        except httpx.HTTPError as e:
            raise HermesError(f"Гермес не отвечает ({type(e).__name__})") from e
        if r.status_code not in (200, 201, 409):
            raise _err(r)

    def messages(self, session_id: str) -> list[dict]:
        try:
            return self.call("GET", f"/api/sessions/{session_id}/messages").get("data", [])
        except HermesError as e:
            if e.status == 404:
                return []
            raise

    def stop(self, run_id: str) -> dict:
        return self.call("POST", f"/v1/runs/{run_id}/stop", {})

    def approval(self, run_id: str, choice: str) -> dict:
        return self.call("POST", f"/v1/runs/{run_id}/approval", {"choice": choice})

    def jobs(self) -> list[dict]:
        return self.call("GET", "/api/jobs?include_disabled=true").get("jobs", [])

    def notify(self, text: str) -> None:
        """Сообщение в Telegram без модели: webhook Hermes с deliver_only, подпись HMAC-SHA256 «<ts>.<тело>»."""
        if not self.can_notify:
            raise HermesError("Уведомления не настроены: нет TASKHUB_HERMES_WEBHOOK_URL или секрета")
        body = json.dumps({"text": text}, ensure_ascii=False).encode()
        ts = str(int(time.time()))
        sig = hmac.new(self.webhook_secret.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
        try:
            r = httpx.post(self.webhook_url, content=body, timeout=15, verify=tls(), headers={
                "Content-Type": "application/json", "X-Webhook-Timestamp": ts, "X-Webhook-Signature-V2": sig,
                "X-Request-ID": f"taskhub-{ts}-{hashlib.sha1(body).hexdigest()[:10]}"})
        except httpx.HTTPError as e:
            raise HermesError(f"Webhook Гермеса не отвечает ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise _err(r)

    # ---------- асинхронно: поток ответа ----------

    async def stream(self, session_id: str, message: str, system_message: str) -> AsyncIterator[tuple[str, dict]]:
        """Ход чата: (имя события, данные). События Hermes: run.started, message.started, assistant.delta,
        tool.started/completed/failed, approval.request, assistant.completed, run.completed/failed/cancelled, error, done."""
        self._need()
        timeout = httpx.Timeout(connect=10, read=600, write=30, pool=10)
        async with httpx.AsyncClient(timeout=timeout, verify=tls()) as c:
            async with c.stream("POST", f"{self.url}/api/sessions/{session_id}/chat/stream", headers=self._h(),
                                json={"message": message, "system_message": system_message}) as r:
                if r.status_code >= 400:
                    await r.aread()
                    raise _err(r)
                event, data = None, []
                async for line in r.aiter_lines():
                    if line == "":
                        if event:
                            raw = "\n".join(data)
                            try:
                                payload = json.loads(raw) if raw else {}
                            except ValueError:
                                payload = {"raw": raw}
                            yield event, payload if isinstance(payload, dict) else {"value": payload}
                        event, data = None, []
                    elif line.startswith(":"):
                        continue
                    elif line.startswith("event:"):
                        event = line[6:].strip()
                    elif line.startswith("data:"):
                        data.append(line[5:].lstrip())
