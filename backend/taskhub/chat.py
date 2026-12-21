"""Чат с Гермесом в Task Hub: общий (панель на всех экранах) и у каждой задачи свой. Один чат = сессия Hermes.

Ход идёт в фоне Task Hub, а не в браузере: Hermes обрывает ход, если клиент отключился, поэтому поток держит сервер,
а браузер читает его копию (GET /api/chat/stream) и может уйти со страницы и вернуться. История — из Hermes
(/api/sessions/{id}/messages) плюс то, что видно только здесь: действия Гермеса с «Откатить», предложения
«Подтвердить», сообщения, которые он написал первым (Notice).
"""
from __future__ import annotations

import asyncio
import logging
import json
import secrets
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from . import activity as A
from . import proposals as P
from . import services as S
from .hermes_client import Hermes, HermesError
from .models import ChatThread, Notice, Task, utcnow

log = logging.getLogger("taskhub.chat")

HIDDEN_TOOLS = ("tool_describe", "tool_search")  # служебные инструменты Hermes — в чате не показываем
TONE = {"short": "коротко и по делу", "detailed": "подробно"}


def _key(task_id: int | None) -> str:
    return f"task:{task_id}" if task_id else "main"


def _iso(ts: float | None) -> str | None:
    if ts is None:
        return None
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@dataclass
class Run:
    key: str
    task_id: int | None
    session_id: str
    text: str
    run_id: str | None = None
    events: list[dict] = field(default_factory=list)
    done: bool = False
    started: float = field(default_factory=time.time)
    wake: asyncio.Event = field(default_factory=asyncio.Event)

    def push(self, ev: dict) -> None:
        ev["seq"] = len(self.events)
        self.events.append(ev)
        self.wake.set()
        self.wake = asyncio.Event()


def system_message(db, task: Task | None) -> str:
    st = S.get_settings(db)
    limit = st.get("hermes_bulk_limit", 5)
    lines = [
        f"Ты — Гермес, помощник пользователя в Task Hub (его личная система задач). Пиши по-русски, "
        f"{TONE.get(st.get('tone'), TONE['short'])}. Не называй имён инструментов и не пересказывай их вызовы.",
        f"Сегодня {S.today(db).isoformat()}, часовой пояс {st['tz']}.",
    ]
    if task is not None:
        lines.append(f"Это чат задачи №{task.id} «{task.title}» (task_id={task.id}). «Эта задача», «здесь» — она. "
                     "Перед ответом посмотри её карточку инструментом Task Hub get_task.")
        lines.append(f"«Разбить на шаги» — предложи пункты чек-листа одним propose_changes с task_id={task.id}.")
    else:
        lines.append("Это общий чат Task Hub — на любые задачи, план дня, переносы, цепочки и шаблоны.")
    lines += [
        f"Правила пользователя: больше {limit} изменений за раз не делай сам — собери их в одно предложение "
        "инструментом Task Hub propose_changes, пользователь нажмёт «Подтвердить». "
        + ("Удаление и архив — только через propose_changes. " if st.get("hermes_delete", "ask") == "ask" else "")
        + "Мелкие правки (1–2 действия) делай сразу — их можно откатить из журнала.",
        "После propose_changes коротко скажи, что ждёт подтверждения, и не повторяй список — карточку пользователь видит.",
    ]
    return "\n".join(lines)


def done_note_prompt(task_id: int, item: str, note: str) -> str:
    return (f"[Task Hub] Записано «Что сделано» к пункту «{item[:200]}»: «{note[:1500]}». Сверьте со своими "
            f"реестрами (list_registries, find_records): если из этого следуют новые или изменённые записи — "
            f"соберите их одним propose_changes с task_id={task_id}, не меняйте сами. Менять нечего — ответьте "
            f"одной строкой.")


def register(app: FastAPI, SM, cfg) -> None:
    hermes = Hermes(cfg.hermes_url, cfg.hermes_key, cfg.hermes_webhook_url, cfg.hermes_webhook_secret)
    app.state.hermes = hermes
    runs: dict[str, Run] = {}
    tasks: set[asyncio.Task] = set()
    act: A.Activity = app.state.activity

    # ---------- сессии ----------

    def thread_of(db, task_id: int | None, create: bool = False) -> ChatThread | None:
        q = select(ChatThread).where(ChatThread.task_id == task_id if task_id else ChatThread.task_id.is_(None))
        th = db.scalars(q).first()
        if th is None and create:
            th = ChatThread(task_id=task_id, session_id=f"taskhub-{'task-%d' % task_id if task_id else 'main'}-"
                                                       f"{secrets.token_hex(4)}")
            db.add(th)
            db.flush()
        return th

    def human_tool(tool: str, args: dict | None) -> str | None:
        if tool in HIDDEN_TOOLS:
            return None
        what, _ = act.describe(A.Job(id="chat", source="chat"), tool, args if isinstance(args, dict) else {})
        return what

    # ---------- ход ----------

    async def drive(run: Run, system: str) -> None:
        tools: dict[str, str] = {}
        try:
            async for ev, d in hermes.stream(run.session_id, run.text, system):
                if d.get("run_id") and not run.run_id:
                    run.run_id = d["run_id"]
                    act.bind(run.session_id, run.task_id, run.run_id)
                    run.push({"t": "start", "run_id": run.run_id})
                if ev == "assistant.delta" and d.get("delta"):
                    run.push({"t": "delta", "text": d["delta"]})
                elif ev == "tool.started":
                    name = d.get("tool_name") or ""
                    words = human_tool(name, d.get("args"))
                    cid = d.get("tool_call_id") or f"{name}-{len(run.events)}"
                    if words:
                        tools[cid] = words
                        run.push({"t": "tool", "id": cid, "text": words})
                elif ev in ("tool.completed", "tool.failed"):
                    cid = d.get("tool_call_id")
                    if cid in tools:
                        run.push({"t": "tool_done", "id": cid, "ok": ev == "tool.completed"})
                    elif ev == "tool.failed":
                        # id мог не прийти в started — сопоставить по имени последнего незакрытого
                        words = human_tool(d.get("tool_name") or "", None)
                        if words:
                            run.push({"t": "tool_done", "id": None, "text": words, "ok": False})
                elif ev == "approval.request":
                    run.push({"t": "approval", "text": d.get("description") or "Гермес просит разрешения",
                              "command": d.get("command"), "choices": d.get("choices") or ["once", "deny"]})
                elif ev == "assistant.completed" and d.get("content") and not any(e["t"] == "delta" for e in run.events):
                    run.push({"t": "delta", "text": d["content"]})
                elif ev in ("run.failed", "error"):
                    msg = d.get("message") or d.get("error") or "ход прервался"
                    run.push({"t": "done", "ok": False, "error": f"Гермес: {str(msg)[:200]}"})
                elif ev == "run.cancelled":
                    run.push({"t": "done", "ok": False, "stopped": True})
                elif ev == "run.completed":
                    run.push({"t": "done", "ok": True, "interrupted": bool(d.get("interrupted"))})
        except HermesError as e:
            run.push({"t": "done", "ok": False, "error": e.message})
        except Exception as e:  # поток оборвался
            run.push({"t": "done", "ok": False, "error": f"Связь с Гермесом оборвалась ({type(e).__name__})"})
        finally:
            if not any(e["t"] == "done" for e in run.events):
                run.push({"t": "done", "ok": True})
            run.done = True
            run.wake.set()
            with SM() as db:
                th = db.scalars(select(ChatThread).where(ChatThread.session_id == run.session_id)).first()
                if th:
                    th.last_at = utcnow()
                    db.commit()
            nxt = queued.get(run.key)
            if nxt:
                t = asyncio.create_task(enqueue(run.task_id, nxt.pop(0)))
                tasks.add(t)
                t.add_done_callback(tasks.discard)

    async def start(task_id: int | None, text: str) -> Run:
        text = (text or "").strip()
        if not text:
            raise HTTPException(400, "Пустое сообщение")
        if not hermes.configured:
            raise HTTPException(409, "Гермес не подключён к Task Hub: нет адреса API-сервера Hermes")
        key = _key(task_id)
        cur = runs.get(key)
        if cur and not cur.done:
            raise HTTPException(409, "Гермес ещё отвечает в этом чате — дождитесь или остановите")
        with SM() as db:
            task = S.get_task(db, task_id) if task_id else None
            th = thread_of(db, task_id, create=True)
            # Hermes требует уникальное название сессии, а задачи с одинаковым именем — обычное дело
            # («Подготовить 20 аккаунтов» в каждой партии): номер задачи и хвост id сессии
            tail = th.session_id.rsplit("-", 1)[-1]
            title = f"Task Hub · №{task.id} {task.title[:80]} · {tail}" if task else f"Task Hub · общий чат · {tail}"
            system = system_message(db, task)
            db.commit()
            sid = th.session_id
        try:
            await asyncio.to_thread(hermes.ensure_session, sid, title)
        except HermesError as e:
            raise HTTPException(502, e.message) from e
        run = Run(key=key, task_id=task_id, session_id=sid, text=text)
        runs[key] = run
        act.bind(sid, task_id)
        t = asyncio.create_task(drive(run, system))
        tasks.add(t)
        t.add_done_callback(tasks.discard)
        return run

    app.state.chat_start = start

    # ---------- очередь: сообщения от самого Task Hub ждут, пока Гермес договорит ----------

    queued: dict[str, list[str]] = {}

    async def enqueue(task_id: int | None, text: str) -> str:
        """Чат свободен — отправить сразу; занят — после текущего ответа. Ошибки — в журнал сервера, не наружу."""
        key = _key(task_id)
        cur = runs.get(key)
        if cur and not cur.done:
            queued.setdefault(key, []).append(text)
            return "queued"
        try:
            await start(task_id, text)
        except (HTTPException, S.ServiceError) as e:
            log.warning("chat enqueue %s: %s", key, getattr(e, "detail", None) or getattr(e, "message", e))
            return "failed"
        return "started"

    app.state.chat_enqueue = enqueue

    async def after_done_note(task_id: int, item: str, note: str) -> None:
        """«Что сделано» записано, реестры есть — Гермес сверяет записи и приносит «Подтвердить»."""
        await enqueue(task_id, done_note_prompt(task_id, item, note))

    app.state.chat_after_done_note = after_done_note

    # ---------- история ----------

    def history(db, task_id: int | None) -> list[dict]:
        th = thread_of(db, task_id)
        items: list[dict] = []
        err = None
        if th is not None and hermes.configured:
            try:
                msgs = hermes.messages(th.session_id)
            except HermesError as e:
                msgs, err = [], e.message
            pending_tools: list[str] = []
            for m in msgs[-200:]:
                at = _iso(m.get("timestamp"))
                role = m.get("role")
                if role == "user" and (m.get("content") or "").strip():
                    items.append({"kind": "msg", "role": "me", "text": m["content"], "at": at})
                elif role == "assistant":
                    for tc in m.get("tool_calls") or []:
                        fn = (tc or {}).get("function") or {}
                        try:
                            args = json.loads(fn.get("arguments") or "{}")
                        except ValueError:
                            args = {}
                        w = human_tool(fn.get("name") or "", args)
                        if w and w not in pending_tools:
                            pending_tools.append(w)
                    if (m.get("content") or "").strip():
                        items.append({"kind": "msg", "role": "hermes", "text": m["content"], "at": at,
                                      "tools": pending_tools})
                        pending_tools = []
            if pending_tools:
                items.append({"kind": "msg", "role": "hermes", "text": "", "at": items[-1]["at"] if items else None,
                              "tools": pending_tools})
        # действия Гермеса — с «Откатить»
        for g in S.journal(db, actor="hermes", task_id=task_id, days=7 if task_id else 2)[:40]:
            items.append({"kind": "act", "at": g["at"], "group": g})
        # предложения
        for p in P.listing(db, state=None, task_id=task_id, limit=30):
            if task_id is None and p.state != "pending" and p.task_id is not None:
                continue
            items.append({"kind": "proposal", "at": S._dt(p.created_at), "proposal": P.as_dict(p)})
        # Гермес написал первым
        q = select(Notice).where(Notice.task_id == task_id if task_id else Notice.task_id.is_(None)) \
            .order_by(Notice.id.desc()).limit(20)
        for n in db.scalars(q):
            items.append({"kind": "notice", "at": S._dt(n.created_at), "text": n.text,
                          "sent_at": S._dt(n.sent_at), "error": n.error, "due_at": S._dt(n.due_at)})
        # предложение показываем после ответа Гермеса в том ходе, где он его сделал (как в макете: текст, потом карточка)
        replies = sorted(i["at"] for i in items if i["kind"] == "msg" and i["role"] == "hermes" and i["at"])

        def order(x):
            at = x["at"] or ""
            if x["kind"] == "proposal":
                nxt = next((r for r in replies if r >= at), None)
                if nxt:
                    return nxt + "~"
            return at

        items.sort(key=order)
        return items, err

    @app.get("/api/chat")
    def chat_get(task_id: int | None = None):
        with SM() as db:
            if task_id:
                S.get_task(db, task_id)
            items, err = history(db, task_id)
        run = runs.get(_key(task_id))
        return {"configured": hermes.configured, "error": err, "items": items,
                "busy": bool(run and not run.done), "pending": run.text if run and not run.done else None}

    @app.post("/api/chat")
    async def chat_send(body: dict = Body(...)):
        task_id = body.get("task_id") if isinstance(body.get("task_id"), int) else None
        try:
            run = await start(task_id, str(body.get("text") or ""))
        except S.ServiceError as e:
            raise HTTPException(e.status, e.message) from e
        return {"ok": True, "session_id": run.session_id}

    @app.get("/api/chat/stream")
    async def chat_stream(request: Request, task_id: int | None = None, since: int = 0):
        key = _key(task_id)

        async def gen():
            run = runs.get(key)
            if run is None:
                yield "event: idle\ndata: {}\n\n"
                return
            i = max(0, since)
            yield f"event: user\ndata: {json.dumps({'text': run.text}, ensure_ascii=False)}\n\n"
            while True:
                wake = run.wake
                while i < len(run.events):
                    ev = run.events[i]
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
                    i += 1
                    if ev["t"] == "done":
                        return
                if run.done and i >= len(run.events):
                    return
                if await request.is_disconnected():
                    return
                try:
                    await asyncio.wait_for(wake.wait(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"

        return StreamingResponse(gen(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    def live(task_id: int | None) -> Run:
        run = runs.get(_key(task_id))
        if run is None or run.done or not run.run_id:
            raise HTTPException(409, "Гермес сейчас не отвечает в этом чате")
        return run

    @app.post("/api/chat/stop")
    async def chat_stop(body: dict = Body(default={})):
        run = live(body.get("task_id") if isinstance(body.get("task_id"), int) else None)
        try:
            await asyncio.to_thread(hermes.stop, run.run_id)
        except HermesError as e:
            raise HTTPException(502, e.message) from e
        return {"ok": True}

    @app.post("/api/chat/approval")
    async def chat_approval(body: dict = Body(...)):
        run = live(body.get("task_id") if isinstance(body.get("task_id"), int) else None)
        choice = body.get("choice")
        if choice not in ("once", "session", "always", "deny"):
            raise HTTPException(400, "choice: once, session, always или deny")
        # «approved» уходит в поток до ответа Гермеса: после разрешения он сразу продолжает ход,
        # и его события не должны обогнать снятие карточки
        asked = next((e for e in reversed(run.events) if e["t"] == "approval"), None)
        run.push({"t": "approved", "choice": choice})
        try:
            await asyncio.to_thread(hermes.approval, run.run_id, choice)
        except HermesError as e:
            if asked:  # не дошло — вернуть карточку с вопросом
                run.push({k: v for k, v in asked.items() if k != "seq"})
            raise HTTPException(502, e.message) from e
        return {"ok": True}
