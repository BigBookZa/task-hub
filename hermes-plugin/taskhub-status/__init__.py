"""Плагин Hermes Agent 1.0.8: шлёт в Task Hub, что делает Гермес, — для строки состояния.

Хуки только кладут событие в очередь и сразу возвращаются; отправляет фоновый поток пачками
(POST {url}/api/hermes/events, Authorization: Bearer <токен MCP Task Hub>). Раз в 30 с — «я на связи».
Дело — один ход агента: session_id + turn_id. Аргументы инструментов уходят только для инструментов
Task Hub (по ним Task Hub пишет «Отмечает пункты чек-листа в «…»»); команды, файлы и прочее не уходят.
"""
from __future__ import annotations

import logging
import os
import queue
import threading
import time

log = logging.getLogger(__name__)

HELLO_SEC = 30
_Q: "queue.Queue[dict]" = queue.Queue(maxsize=5000)
_STOP = threading.Event()
_LOCK = threading.Lock()
_CUR: dict[str, str] = {}      # session_id -> id текущего дела
_WRITING: set[str] = set()     # дела, о которых уже сказали «пишет ответ»
_CTX = None
_CFG = {"url": "", "token": ""}
_STARTED = False


def _post(url: str, token: str, events: list[dict]) -> None:
    import requests

    requests.post(url, json={"events": events}, headers={"authorization": f"Bearer {token}"}, timeout=5)


def _put(ev: dict) -> None:
    try:
        _Q.put_nowait(ev)
    except queue.Full:
        pass


def _source() -> dict:
    """Откуда дело: вызывать только внутри хука — там видны contextvars хода."""
    out: dict = {}
    try:
        cron = _CTX.current_cron_execution() if _CTX else None
    except Exception:
        cron = None
    if cron is not None:
        return {"source": "schedule", "cron_id": str(cron.job_id), "title": str(getattr(cron, "job_name", "") or "")}
    surface = ""
    try:
        surface = (_CTX.session_surface() if _CTX else "") or ""
    except Exception:
        pass
    out["source"] = {"telegram": "telegram", "api_server": "api", "cli": "cli", "tui": "cli", "desktop": "cli"}.get(surface, "api")
    return out


def _job(kw: dict, start: bool = False) -> str | None:
    sid = str(kw.get("session_id") or "")
    if not sid:
        return None
    with _LOCK:
        if start:
            jid = f"{sid}:{kw.get('turn_id') or int(time.time())}"
            _CUR[sid] = jid
            return jid
        return _CUR.get(sid)


def _is_taskhub(tool: str) -> bool:
    return "taskhub" in tool.lower()


# ---------- хуки: быстрые, синхронные, ничего не бросают ----------

def _turn_start(**kw):
    jid = _job(kw, start=True)
    if jid:
        src = _source()
        sid = str(kw.get("session_id") or "")
        ev = {"type": "start", "job": jid, "session_id": sid, **src}
        if src.get("source") == "api" and sid.startswith("run_"):
            ev["run_id"] = sid  # session_id == run_id у /v1/runs без своей сессии
        if not ev.get("title"):
            ev["title"] = " ".join(str(kw.get("user_message") or "").split())[:80]
        _put(ev)
    return None  # pre_llm_call: ничего не добавляем в запрос


def _delta(**kw):
    if kw.get("kind") != "text":
        return
    jid = _job(kw)
    if jid and jid not in _WRITING:
        _WRITING.add(jid)
        _put({"type": "state", "job": jid, "state": "write"})


def _tool_start(**kw):
    jid = _job(kw)
    if not jid:
        return
    tool = str(kw.get("tool_name") or "")
    ev = {"type": "state", "job": jid, "state": "work", "tool": tool}
    if _is_taskhub(tool) and isinstance(kw.get("args"), dict):
        ev["args"] = {k: v for k, v in kw["args"].items() if isinstance(v, (int, str, bool)) and len(str(v)) <= 200}
    _WRITING.discard(jid)
    _put(ev)


def _tool_done(**kw):
    jid = _job(kw)
    if jid:
        _put({"type": "state", "job": jid, "state": "think"})


_ASK = {"approval": "Просит разрешения", "clarify": "Задал вопрос", "sudo": "Просит пароль администратора"}


def _human(**kw):
    jid = _job(kw)
    if jid:
        prompt = " ".join(str(kw.get("prompt") or "").split())[:160]
        what = _ASK.get(str(kw.get("kind")), "Ждёт вашего ответа") + (f": {prompt}" if prompt else "")
        _put({"type": "state", "job": jid, "state": "wait", "what": what})


def _human_done(**kw):
    jid = _job(kw)
    if jid:
        _put({"type": "state", "job": jid, "state": "think"})


def _turn_end(**kw):
    sid = str(kw.get("session_id") or "")
    with _LOCK:
        jid = _CUR.pop(sid, None)
    if not jid:
        return
    _WRITING.discard(jid)
    if kw.get("interrupted"):
        _put({"type": "end", "job": jid, "stopped": True})
    elif kw.get("failed"):
        why = str(kw.get("failure_class") or kw.get("turn_exit_reason") or "").replace("_", " ")
        _put({"type": "end", "job": jid, "ok": False, "error": f"Ход прервался: {why}" if why else "Ход прервался с ошибкой"})
    else:
        _put({"type": "end", "job": jid, "ok": True})


def _stopped(**kw):
    # /stop в Telegram или терминале: on_session_end с interrupted придёт следом — здесь только на всякий случай
    return None


# ---------- фоновые потоки ----------

def _sender():
    while not _STOP.is_set():
        try:
            batch = [_Q.get(timeout=1)]
        except queue.Empty:
            continue
        while len(batch) < 50:
            try:
                batch.append(_Q.get_nowait())
            except queue.Empty:
                break
        if not _CFG["url"] or not _CFG["token"]:
            continue
        try:
            _post(_CFG["url"].rstrip("/") + "/api/hermes/events", _CFG["token"], batch)
        except Exception as e:  # Task Hub недоступен — события теряются, строка покажет «не подключён»
            log.debug("taskhub-status: %s", e)


def _hello():
    while True:
        _put({"type": "hello"})
        if _STOP.wait(HELLO_SEC):
            return


def register(ctx):
    global _CTX, _STARTED
    _CTX = ctx

    def cfg(key, env):
        try:
            v = ctx.get_config(key)
        except Exception:
            v = None
        return str(v or os.environ.get(env, "") or "")

    _CFG["url"], _CFG["token"] = cfg("url", "TASKHUB_URL"), cfg("token", "TASKHUB_MCP_TOKEN")
    if not _STARTED:  # при перезагрузке плагина потоки не дублируем
        _STARTED = True
        _STOP.clear()
        threading.Thread(target=_sender, name="taskhub-status-send", daemon=True).start()
        threading.Thread(target=_hello, name="taskhub-status-hello", daemon=True).start()
        try:
            ctx.on_unload(_unload)
        except Exception:
            pass
    for hook, cb in (("pre_llm_call", _turn_start), ("on_stream_delta", _delta), ("on_tool_start", _tool_start),
                     ("post_tool_call", _tool_done), ("on_human_input_request", _human),
                     ("on_human_input_resolved", _human_done), ("on_session_end", _turn_end),
                     ("agent_loop_stopped", _stopped)):
        ctx.register_hook(hook, cb)


def _unload():
    global _STARTED
    _STOP.set()
    _STARTED = False
