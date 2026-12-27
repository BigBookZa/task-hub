"""REST строки состояния Гермеса: события от плагина, сводка для веба, поток, «Остановить», «Закрыть»."""
from __future__ import annotations

import asyncio
import hmac
import json
import logging
import re
import time
from datetime import datetime, timezone

import httpx
from fastapi import Body, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import select

from . import activity as A
from . import services as S
from .models import ChainTemplate, ChecklistItem, Change, Record, Task

log = logging.getLogger("taskhub.hermes")
SAFE_ID = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}")


def register(app: FastAPI, SM, cfg, version: str = "") -> A.Activity:
    def title_of(db, task_id) -> str | None:
        t = db.get(Task, task_id) if isinstance(task_id, int) else None
        return t.title if t else None

    def describe(job: A.Job, tool: str, args: dict) -> tuple[str, int | None]:
        name = A.taskhub_tool(tool)
        if not name:
            return A.hermes_words(tool), None
        tpl = A.TASKHUB_WORDS[name]
        with SM() as db:
            tid = args.get("task_id") if isinstance(args.get("task_id"), int) else None
            if tid is None and isinstance(args.get("item_id"), int):
                it = db.get(ChecklistItem, args["item_id"])
                tid = it.task_id if it else None
            if tid is None and isinstance(args.get("blocked_id"), int):
                tid = args["blocked_id"]
            task = title_of(db, tid) or title_of(db, args.get("blocker_id"))
            task2 = title_of(db, args.get("blocked_id"))
            if name == "link_tasks":
                task = title_of(db, args.get("blocker_id"))
            if name == "run_template" and isinstance(args.get("template_id"), int):
                tp = db.get(ChainTemplate, args["template_id"])
                if tp:
                    tpl = f"Запускает шаблон «{A.short(tp.name, 40)}»" + (" — цепочка {name}" if args.get("name") else "")
            record = None
            if isinstance(args.get("record_id"), int):
                from . import registries as R

                rec = db.get(Record, args["record_id"])
                record = R.rec_title(R.fields_of(db, rec.registry_id), rec) if rec else None
        q = lambda s: f"«{A.short(s, 50)}»" if s else ""  # noqa: E731
        reg = args.get("registry") if isinstance(args.get("registry"), str) else None
        text = " ".join(tpl.format(task=q(task), task2=q(task2), title=q(args.get("title")),
                                   name=q(args.get("name")), registry=q(reg), record=q(record)).split())
        # имени нет — убрать висящий хвост: «Отмечает пункты чек-листа в» → «Отмечает пункты чек-листа»
        while text.split(" ")[-1] in ("в", "к", "и", "у", "—") and " " in text:
            text = text.rsplit(" ", 1)[0]
        return text, tid

    act = A.Activity(describe)
    app.state.activity = act

    def authorized(req: Request) -> bool:
        got = req.headers.get("authorization", "")
        return bool(cfg.mcp_token) and hmac.compare_digest(got.encode(), f"Bearer {cfg.mcp_token}".encode())

    def groups_of(db, job: A.Job) -> list[str]:
        if job.state != "done" or job.ended_at is None:
            return []
        a = datetime.fromtimestamp(job.started - 1, timezone.utc).replace(tzinfo=None)
        b = datetime.fromtimestamp(job.ended_at + 2, timezone.utc).replace(tzinfo=None)
        rows = db.execute(select(Change.group_id).where(Change.actor == "hermes", Change.at >= a, Change.at <= b,
                                                        Change.undone_by.is_(None), Change.undo_of.is_(None))
                          .group_by(Change.group_id).order_by(Change.group_id)).all()
        return [g for (g,) in rows]

    def stop_info(job: A.Job) -> tuple[bool, str]:
        if job.state in ("done", "error"):
            return False, ""
        if job.run_id and cfg.hermes_url:
            return True, ""
        if job.cron_id and cfg.hermes_dashboard_url:
            return True, ""
        if job.source == "telegram":
            return False, "из Telegram не остановить"
        return False, ""

    rev = app.state.rev

    def status() -> dict:
        n = rev.n  # до чтения: изменилось по ходу — номер вырастет ещё раз и придёт отдельно
        jobs = act.snapshot()
        with SM() as db:
            out = []
            for j in jobs:
                title = title_of(db, j.task_id)
                can, note = stop_info(j)
                out.append({
                    "id": j.id, "state": j.state, "source": j.source, "what": A.text_for(j, title),
                    "task_id": j.task_id if title else None, "task_title": title,
                    "started_at": A._iso(j.started), "state_at": A._iso(j.state_at),
                    "link": f"/task/{j.task_id}" if title else (j.chat_link or None), "can_stop": can, "stop_note": note,
                    "chat_label": j.chat_label or None,
                    "groups": groups_of(db, j),
                })
            last = S.journal(db, actor="hermes", days=30, limit=1)
            today = S.today(db).isoformat()
        return {"rev": n, "today": today, "version": version,
                "connected": act.online(), "now": A._iso(time.time()), "jobs": out,
                "seen_at": A._iso(act.seen_at) if act.seen_at else None,
                "last": {"summary": last[0]["summary"], "at": last[0]["at"], "group_id": last[0]["group_id"]} if last else None}

    @app.post("/api/hermes/events")
    def hermes_events(req: Request, body: dict | list = Body(...)):
        if not authorized(req):
            return JSONResponse({"error": "Unauthorized"}, status_code=401, headers={"www-authenticate": "Bearer"})
        evs = body.get("events", [body]) if isinstance(body, dict) else body
        bad = []
        for ev in evs[:200]:
            try:
                act.feed(ev if isinstance(ev, dict) else {})
            except ValueError as e:
                bad.append(str(e))
        return {"ok": not bad, "errors": bad}

    @app.get("/api/hermes/status")
    def hermes_status():
        return status()

    @app.get("/api/hermes/stream")
    async def hermes_stream(request: Request):
        async def gen():
            seen, last_sent = None, 0.0
            while not await request.is_disconnected():
                v = (act.tick(), rev.n)
                now = time.monotonic()
                if v != seen or now - last_sent > 15:
                    data = await run_in_threadpool(status)
                    yield f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
                    seen, last_sent = v, now
                await asyncio.sleep(0.4)

        return StreamingResponse(gen(), media_type="text/event-stream",
                                 headers={"cache-control": "no-cache", "x-accel-buffering": "no"})

    @app.post("/api/hermes/jobs/{job_id}/stop")
    def hermes_stop(job_id: str):
        job = act.get(job_id)
        if not job:
            return JSONResponse({"error": "Это дело уже закончилось"}, status_code=404)
        can, note = stop_info(job)
        if not can:
            return JSONResponse({"error": "Это дело остановить нельзя" + (f": {note}" if note else "")}, status_code=409)
        # номера приходят от плагина — в адрес попадают только простые знаки (без «/», «?», «..»)
        rid = job.run_id if job.run_id and cfg.hermes_url else None
        cid = None if rid else job.cron_id
        if not SAFE_ID.fullmatch(rid or cid or ""):
            return JSONResponse({"error": "Странный номер дела — остановить нельзя"}, status_code=400)
        if rid:
            url = f"{cfg.hermes_url}/v1/runs/{rid}/stop"
        else:
            url = f"{cfg.hermes_dashboard_url}/api/cron/jobs/{cid}/cancel"
        headers = {"authorization": f"Bearer {cfg.hermes_key}"} if cfg.hermes_key else {}
        try:
            r = httpx.post(url, headers=headers, timeout=10)
        except httpx.HTTPError as e:
            log.warning("hermes stop failed: %s", e)
            return JSONResponse({"error": "Гермес не ответил — остановить не удалось"}, status_code=502)
        if r.status_code >= 400:
            return JSONResponse({"error": f"Гермес отказал ({r.status_code}) — остановить не удалось"}, status_code=502)
        return {"ok": True}

    @app.post("/api/hermes/jobs/{job_id}/dismiss")
    def hermes_dismiss(job_id: str):
        return {"ok": act.dismiss(job_id)}

    if cfg.dev:
        @app.post("/api/dev/hermes/reset")
        def dev_hermes_reset():
            act.reset()
            return {"ok": True}

    return act
