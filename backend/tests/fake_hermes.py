"""Поддельный Hermes 1.0.8 для тестов и e2e: API-сервер (сессии, поток ответа, ходы, задания) и webhook.

Ведёт себя по тексту сообщения:
  «долго»     — пишет медленно, пока не остановят (/v1/runs/{id}/stop → run.cancelled);
  «разреши»   — просит разрешения (approval.request) и ждёт ответа (/v1/runs/{id}/approval);
  «разбей»    — как живой Гермес вызывает Task Hub по MCP: propose_changes с тремя пунктами чек-листа;
  «Собери шаблон цепочки» — propose_changes: новый тип задачи и шаблон, шаг которого этого типа;
  «Возьми пункт … item_id=N» — check_item и add_done_note по MCP;
  «сломайся»  — run.failed;
  остальное   — ответ «Принял: …» с вызовом get_task.
Если заданы FAKE_TASKHUB_URL и FAKE_TASKHUB_TOKEN, ещё и шлёт события строки состояния, как плагин.
Запуск отдельно: uvicorn fake_hermes:app --app-dir backend/tests --port 8793
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import time

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Mount, Route

KEY = os.environ.get("FAKE_HERMES_KEY", "fake-key")
HOOK_SECRET = os.environ.get("FAKE_HOOK_SECRET", "fake-hook-secret")
TLS = httpx.create_ssl_context()  # один на процесс: иначе httpx читает сертификаты на каждый вызов

# hook_error — текст отказа webhook (Hermes отвечает 502, когда Telegram не принял сообщение); пусто — доставляет
STATE: dict = {"sessions": {}, "runs": {}, "jobs": {}, "webhooks": [], "calls": [], "hook_error": ""}


def reset() -> None:
    STATE.update(sessions={}, runs={}, jobs={}, webhooks=[], calls=[], hook_error="")


def _auth(req: Request):
    if req.headers.get("authorization") != f"Bearer {KEY}":
        return JSONResponse({"error": {"message": "bad key", "code": "gateway_auth_failed"}}, status_code=401)
    return None


async def health(req: Request):
    return JSONResponse({"status": "ok", "platform": "hermes-agent", "version": "1.0.8"})


async def capabilities(req: Request):
    return _auth(req) or JSONResponse({"object": "hermes.api_server.capabilities", "platform": "hermes-agent"})


async def sessions_create(req: Request):
    if (e := _auth(req)):
        return e
    b = await req.json()
    sid = b.get("id") or f"api_{int(time.time())}_{secrets.token_hex(4)}"
    if sid in STATE["sessions"]:
        return JSONResponse({"error": "exists"}, status_code=409)
    # как Hermes 1.0.8: название сессии уникально (проверено на живом 21.12.2026)
    dup = next((s["id"] for s in STATE["sessions"].values() if b.get("title") and s["title"] == b.get("title")), None)
    if dup:
        return JSONResponse({"error": {"message": f"Title '{b['title']}' is already in use by session {dup}"}},
                            status_code=400)
    STATE["sessions"][sid] = {"id": sid, "title": b.get("title"), "messages": []}
    return JSONResponse({"object": "hermes.session", "session": {"id": sid}}, status_code=201)


async def session_messages(req: Request):
    if (e := _auth(req)):
        return e
    s = STATE["sessions"].get(req.path_params["sid"])
    if s is None:
        return JSONResponse({"error": "not found"}, status_code=404)
    return JSONResponse({"object": "list", "session_id": s["id"], "data": s["messages"]})


def _mcp(name: str, args: dict) -> dict:
    url, token = os.environ.get("FAKE_TASKHUB_URL"), os.environ.get("FAKE_TASKHUB_TOKEN")
    if not url:
        return {"skipped": True}
    h = {"authorization": f"Bearer {token}", "accept": "application/json, text/event-stream",
         "content-type": "application/json"}
    httpx.post(url + "/mcp", headers=h, timeout=20, verify=TLS, json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "fake-hermes", "version": "1"}}})
    r = httpx.post(url + "/mcp", headers=h, json={"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                                                  "params": {"name": name, "arguments": args}}, timeout=20, verify=TLS)
    return r.json()


def _plugin(events: list[dict]) -> None:
    url, token = os.environ.get("FAKE_TASKHUB_URL"), os.environ.get("FAKE_TASKHUB_TOKEN")
    if url:
        try:
            httpx.post(url + "/api/hermes/events", headers={"authorization": f"Bearer {token}"},
                       json={"events": events}, timeout=5, verify=TLS)
        except httpx.HTTPError:
            pass


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def chat_stream(req: Request):
    if (e := _auth(req)):
        return e
    sid = req.path_params["sid"]
    s = STATE["sessions"].get(sid)
    if s is None:
        return JSONResponse({"error": "session not found"}, status_code=404)
    b = await req.json()
    text, system = b.get("message", ""), b.get("system_message", "")
    STATE["calls"].append({"session_id": sid, "message": text, "system": system})
    run_id = "run_" + secrets.token_hex(8)
    run = {"id": run_id, "stop": asyncio.Event(), "approval": asyncio.Event(), "choice": None, "active": True}
    STATE["runs"][run_id] = run
    mid = "msg_" + secrets.token_hex(6)
    m = re.search(r"task_id=(\d+)", system)
    task_id = int(m.group(1)) if m else None
    job = f"{sid}:{len(s['messages'])}"

    async def gen():
        seq = 0

        def ev(name, **d):
            nonlocal seq
            seq += 1
            return _sse(name, {**d, "session_id": sid, "run_id": run_id, "seq": seq, "ts": time.time()})

        now = time.time()
        s["messages"].append({"role": "user", "content": text, "timestamp": now, "tool_calls": None})
        await asyncio.to_thread(_plugin, [{"type": "start", "job": job, "source": "api", "session_id": sid,
                                           "title": text[:80]}])
        yield ev("run.started", user_message={"role": "user", "content": text})
        yield ev("message.started", message={"id": mid, "role": "assistant"})
        tools: list[dict] = []
        reply = ""
        status = "completed"

        async def tool(name, args, result=None):
            tools.append({"id": "call_" + secrets.token_hex(4), "function": {"name": name, "arguments": json.dumps(args)}})
            await asyncio.to_thread(_plugin, [{"type": "state", "job": job, "state": "work", "tool": name, "args": args}])
            out = [ev("tool.started", message_id=mid, tool_name=name, args=args, preview=None,
                      tool_call_id=tools[-1]["id"])]
            if result is not None:
                await asyncio.to_thread(result)
            await asyncio.sleep(0.15)
            out.append(ev("tool.completed", message_id=mid, tool_name=name, args=None, preview=None,
                          tool_call_id=tools[-1]["id"]))
            return out

        async def propose(title, changes, **more):
            args = {"title": title, "changes": changes, **more}
            return await tool("mcp__taskhub__propose_changes", args, lambda: _mcp("propose_changes", args))

        try:
            if "долго" in text:
                for i in range(400):
                    if run["stop"].is_set():
                        status = "cancelled"
                        break
                    chunk = f"слово{i} "
                    reply += chunk
                    yield ev("assistant.delta", message_id=mid, delta=chunk)
                    await asyncio.sleep(0.25)
            elif "разреши" in text:
                for x in await tool("terminal", {"command": "rm -rf build/tmp"}):
                    yield x
                yield ev("approval.request", command="rm -rf build/tmp", description="Удалить папку build/tmp",
                         message_id=mid, choices=["once", "session", "always", "deny"])
                await asyncio.to_thread(_plugin, [{"type": "state", "job": job, "state": "wait",
                                                   "what": "Просит разрешения: удалить папку build/tmp"}])
                run["waiting"] = True
                await asyncio.wait_for(run["approval"].wait(), timeout=120)
                reply = "Разрешено, удалил." if run["choice"] != "deny" else "Не стал удалять."
                yield ev("assistant.delta", message_id=mid, delta=reply)
            elif "сломайся" in text:
                status = "failed"
            elif "разбей" in text.lower() and task_id:
                for x in await tool("mcp__taskhub__get_task", {"task_id": task_id}):
                    yield x
                changes = [{"tool": "add_checklist_item", "args": {"task_id": task_id, "text": t, "estimate_min": m},
                            "label": t} for t, m in (("Завести 8 почт", 20), ("Профили в антидетекте", 30),
                                                     ("Проверить отпечатки", 15))]
                for x in await propose("Чек-лист на 8 аккаунтов", changes, task_id=task_id):
                    yield x
                reply = "Предлагаю разбить остаток на три шага — подтвердите карточку."
                for w in reply.split(" "):
                    yield ev("assistant.delta", message_id=mid, delta=w + " ")
                    await asyncio.sleep(0.05)
            elif "Собери шаблон цепочки" in text:
                for x in await propose("Шаблон «Партия»", [
                        {"tool": "create_type", "args": {"name": "Прогрев", "hint": "Не больше 10 действий в час.",
                                                         "checklist": ["Лента 15 минут", "10 лайков"],
                                                         "estimate_min": 30, "part": "day"}},
                        {"tool": "create_template", "args": {"name": "Партия", "steps": [
                            {"title": "Проверить прокси", "part": "morning"},
                            {"title": "Подготовить {N} аккаунтов"}, {"type": "Прогрев", "days": 5}]}}]):
                    yield x
                reply = "Собрал три шага и тип задачи «Прогрев» — подтвердите карточку."
                yield ev("assistant.delta", message_id=mid, delta=reply)
            elif (m2 := re.search(r"item_id=(\d+)", text)):
                item = int(m2.group(1))
                for x in await tool("mcp__taskhub__check_item", {"item_id": item, "done": True},
                                    lambda: _mcp("check_item", {"item_id": item, "done": True})):
                    yield x
                for x in await tool("mcp__taskhub__add_done_note", {"item_id": item, "text": "Сделал сам"},
                                    lambda: _mcp("add_done_note", {"item_id": item, "text": "Сделал сам"})):
                    yield x
                reply = "Сделал пункт и записал «Что сделано»."
                yield ev("assistant.delta", message_id=mid, delta=reply)
            else:
                if task_id:
                    for x in await tool("mcp__taskhub__get_task", {"task_id": task_id}):
                        yield x
                for w in ("Принял: ", text[:60], "."):
                    reply += w
                    yield ev("assistant.delta", message_id=mid, delta=w)
                    await asyncio.sleep(0.08)
        except asyncio.TimeoutError:
            status = "failed"
        s["messages"].append({"role": "assistant", "content": "", "tool_calls": tools or None,
                              "timestamp": time.time()} if tools else None)
        s["messages"] = [x for x in s["messages"] if x]
        if reply:
            s["messages"].append({"role": "assistant", "content": reply, "timestamp": time.time(), "tool_calls": None})
        run["active"] = False
        if status == "cancelled":
            await asyncio.to_thread(_plugin, [{"type": "end", "job": job, "stopped": True}])
            yield ev("run.cancelled", interrupted=True)
        elif status == "failed":
            await asyncio.to_thread(_plugin, [{"type": "end", "job": job, "ok": False, "error": "модель не ответила"}])
            yield ev("run.failed", error="модель не ответила")
        else:
            await asyncio.to_thread(_plugin, [{"type": "state", "job": job, "state": "write"},
                                              {"type": "end", "job": job, "ok": True}])
            yield ev("assistant.completed", message_id=mid, content=reply, completed=True)
            yield ev("run.completed", message_id=mid, completed=True, interrupted=False)
        yield ev("done")

    return StreamingResponse(gen(), media_type="text/event-stream")


async def run_stop(req: Request):
    if (e := _auth(req)):
        return e
    run = STATE["runs"].get(req.path_params["rid"])
    if run is None or not run["active"]:
        return JSONResponse({"error": {"code": "run_not_active"}}, status_code=409)
    run["stop"].set()
    return JSONResponse({"run_id": run["id"], "status": "stopping"})


async def run_approval(req: Request):
    if (e := _auth(req)):
        return e
    run = STATE["runs"].get(req.path_params["rid"])
    if run is None or not run["active"]:
        return JSONResponse({"error": {"code": "approval_not_pending"}}, status_code=409)
    run["choice"] = (await req.json()).get("choice")
    run["approval"].set()
    return JSONResponse({"object": "hermes.run.approval_response", "run_id": run["id"], "resolved": True})


async def jobs(req: Request):
    if (e := _auth(req)):
        return e
    if req.method == "GET":
        return JSONResponse({"jobs": list(STATE["jobs"].values())})
    b = await req.json()
    jid = secrets.token_hex(6)
    job = {"id": jid, "name": b["name"], "schedule": {"kind": "cron", "expr": b["schedule"]},
           "schedule_display": b["schedule"], "prompt": b.get("prompt", ""), "deliver": b.get("deliver", "local"),
           "timezone": b.get("timezone"), "enabled": True, "next_run_at": None}
    STATE["jobs"][jid] = job
    return JSONResponse({"job": job})


async def job_one(req: Request):
    if (e := _auth(req)):
        return e
    jid = req.path_params["jid"]
    job = STATE["jobs"].get(jid)
    if job is None:
        return JSONResponse({"error": "not found"}, status_code=404)
    if req.method == "DELETE":
        STATE["jobs"].pop(jid)
        return JSONResponse({"ok": True})
    b = await req.json()
    for k, v in b.items():
        if k == "schedule":
            job["schedule"] = {"kind": "cron", "expr": v}
            job["schedule_display"] = v
        else:
            job[k] = v
    return JSONResponse({"job": job})


async def webhook(req: Request):
    body = await req.body()
    ts = req.headers.get("x-webhook-timestamp", "")
    sig = req.headers.get("x-webhook-signature-v2", "")
    good = hmac.new(HOOK_SECRET.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
    if not ts or not hmac.compare_digest(sig, good) or abs(time.time() - int(ts)) > 300:
        return JSONResponse({"error": "Invalid signature"}, status_code=401)
    if STATE["hook_error"]:
        return JSONResponse({"status": "error", "error": STATE["hook_error"]}, status_code=502)
    STATE["webhooks"].append(json.loads(body)["text"])
    return JSONResponse({"status": "delivered", "route": req.path_params["route"], "target": "telegram"})


async def test_state(req: Request):
    if req.method == "POST":
        # без тела — всё с начала; с телом — поправить: {"hook_error": "…"}, {"jobs": {"<имя>": {"last_status": …}}}
        body = await req.body()
        if not body:
            reset()
            return JSONResponse({"ok": True})
        b = json.loads(body)
        STATE["hook_error"] = b.get("hook_error", STATE["hook_error"])
        for j in STATE["jobs"].values():
            j.update((b.get("jobs") or {}).get(j["name"], {}))
        return JSONResponse({"ok": True})
    return JSONResponse({"webhooks": STATE["webhooks"], "jobs": list(STATE["jobs"].values()), "calls": STATE["calls"],
                         "sessions": list(STATE["sessions"])})


ROUTES = [
    Route("/health", health), Route("/v1/capabilities", capabilities),
    Route("/api/sessions", sessions_create, methods=["POST"]),
    Route("/api/sessions/{sid}/messages", session_messages),
    Route("/api/sessions/{sid}/chat/stream", chat_stream, methods=["POST"]),
    Route("/v1/runs/{rid}/stop", run_stop, methods=["POST"]),
    Route("/v1/runs/{rid}/approval", run_approval, methods=["POST"]),
    Route("/api/jobs", jobs, methods=["GET", "POST"]),
    Route("/api/jobs/{jid}", job_one, methods=["GET", "PATCH", "DELETE"]),
    Route("/webhooks/{route}", webhook, methods=["POST"]),
    Route("/_test/state", test_state, methods=["GET", "POST"]),
]
# профиль Hermes под одним шлюзом: /p/<профиль>/… — те же адреса (как multiplexed gateway Hermes 1.0.8)
app = Starlette(routes=ROUTES + [Mount("/p/{profile}", routes=ROUTES)])
