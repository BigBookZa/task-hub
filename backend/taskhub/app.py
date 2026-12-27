"""FastAPI-приложение: REST для веба, MCP для Гермеса, перенос в 00:00, раздача собранного фронтенда."""
from __future__ import annotations

import contextlib
import logging
import mimetypes
from datetime import date, datetime, timedelta
from pathlib import Path

from fastapi import BackgroundTasks, Body, Depends, FastAPI, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import auth as AUTH, chains as CH, clock, services as S
from .config import Config, load
from .db import Base, Revision, add_missing_columns, make_engine, make_sessionmaker, rebuild_for_autoincrement
from .history import UndoConflict, UndoError, undo_group
from .models import (ARCHIVED, BACKLOG, CARRY, Article, Change, Chain, ChainTemplate, ChecklistItem, Goal, Proposal, Record, Registry,
                     Task, TaskType)

log = logging.getLogger("taskhub")


def app_version(root: Path | None = None) -> str:
    """Версия установки: файл VERSION рядом с пакетом (кладёт установочник); в разработке его нет."""
    f = (root or Path(__file__).resolve().parent.parent) / "VERSION"
    return f.read_text(encoding="utf-8").strip() if f.exists() else "разработка"


def create_app(cfg: Config | None = None) -> FastAPI:
    cfg = cfg or load()
    S.DEFAULTS["tz"] = cfg.default_tz
    engine = make_engine(cfg.db_path)
    Base.metadata.create_all(engine)
    added = add_missing_columns(engine)
    if added:
        log.info("added columns: %s", ", ".join(added))
    rebuilt = rebuild_for_autoincrement(engine)
    if rebuilt:
        log.info("rebuilt with AUTOINCREMENT: %s", ", ".join(rebuilt))
    SM = make_sessionmaker(engine)
    rev = Revision(engine)
    from .balances import startup as balances_startup

    balances_startup(SM)  # «Оплаты» с отметкой; реестр «Балансы» 1.8.0 — в «Оплаты»
    from . import watch as W

    if cfg.dev and not W.units_available():
        W._demo_units = dict(W.DEMO_UNITS)  # на компьютере разработчика systemd нет
    W.startup(SM, cfg.db_path)

    from .mcp_server import build_mcp

    mcp_route, mcp_server = build_mcp(SM, cfg, lambda: app.state.activity)
    scheduler_box: dict = {}

    def carry_now() -> int:
        with SM() as db:
            n = S.run_carry(db)
            db.commit()
            return n

    def pay_tick() -> None:
        from .goals import tick as goals_tick
        from .registries import tick

        try:
            with SM() as db:
                tick(db)
                db.commit()
        except Exception:  # напоминание не должно ронять планировщик
            log.exception("payments tick")
        try:
            with SM() as db:
                goals_tick(db)
                db.commit()
        except Exception:
            log.exception("goals tick")

    def notices_tick() -> None:
        """Дайджесты и напоминания, которым пора, — в очередь; потом отправить всё, чему пришло время."""
        if not app.state.hermes.can_notify:
            return
        for due in (digest_due, reminders_due):
            try:
                with SM() as db:
                    due(db)
                    db.commit()
            except Exception:  # не собралось одно — остальные сообщения всё равно уходят
                log.exception("notices: %s", due.__module__)
        send_due(SM, app.state.hermes)

    def backup_tick() -> None:
        try:
            with SM() as db:
                backup_due(db)
        except Exception:  # причина уже в журнале и в «Настройках»; через час — повтор
            pass

    def balance_tick() -> None:
        from .balances import tick as balances_tick

        try:
            balances_tick(SM)
        except Exception:  # чужой сервис не должен ронять планировщик
            log.exception("balances tick")

    def watch_tick() -> None:
        try:
            W.tick(SM)
        except Exception:
            log.exception("watch tick")

    def schedule() -> None:
        sch = scheduler_box.get("s")
        if sch is None:
            return
        with SM() as db:
            st = S.get_settings(db)
        hh, mm = (int(x) for x in st["carry_at"].split(":"))
        sch.add_job(carry_now, "cron", hour=hh, minute=mm, timezone=st["tz"], id="carry", replace_existing=True)

    @contextlib.asynccontextmanager
    async def lifespan(_app: FastAPI):
        n = carry_now()  # догоняющий перенос, если сервис был выключен в полночь
        if n:
            log.info("catch-up carry: %s", n)
        if cfg.scheduler:
            from apscheduler.schedulers.background import BackgroundScheduler

            scheduler_box["s"] = BackgroundScheduler()
            schedule()
            scheduler_box["s"].add_job(notices_tick, "interval", seconds=30, id="notices", max_instances=1,
                                       coalesce=True, next_run_time=datetime.now())
            scheduler_box["s"].add_job(pay_tick, "interval", minutes=10, id="payments", max_instances=1,
                                       coalesce=True, next_run_time=datetime.now())
            scheduler_box["s"].add_job(balance_tick, "interval", hours=1, id="balances", max_instances=1,
                                       coalesce=True, next_run_time=datetime.now() + timedelta(minutes=1))
            scheduler_box["s"].add_job(watch_tick, "interval", minutes=W.EVERY_MIN, id="watch", max_instances=1,
                                       coalesce=True, next_run_time=datetime.now() + timedelta(seconds=40))
            scheduler_box["s"].add_job(backup_tick, "interval", minutes=10, id="backup", max_instances=1,
                                       coalesce=True, next_run_time=datetime.now())
            scheduler_box["s"].start()
            if app.state.hermes.configured:
                app.state.digests.run_async()
        async with mcp_server.session_manager.run():
            yield
        if scheduler_box.get("s"):
            scheduler_box["s"].shutdown(wait=False)

    # описание API — только в разработке: в установке и на сервере его не видно
    app = FastAPI(title="Task Hub", lifespan=lifespan, docs_url="/api/docs" if cfg.dev else None,
                  redoc_url=None, openapi_url="/api/openapi.json" if cfg.dev else None)
    app.state.sessionmaker = SM
    app.state.rev = rev
    app.state.cfg = cfg
    from .security import Guard, allowed_hosts

    auth = AUTH.Auth(SM, cfg)
    app.state.auth = auth
    auth.register(app)
    app.add_middleware(Guard, hosts=allowed_hosts(cfg.allowed_hosts), auth=auth, rev=rev)
    app.router.routes.append(mcp_route)

    @app.exception_handler(S.ServiceError)
    async def _service_error(_r: Request, e: S.ServiceError):
        return JSONResponse({"error": e.message, **e.extra}, status_code=e.status)

    from starlette.exceptions import HTTPException as StarletteHTTPException

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_r: Request, e: StarletteHTTPException):
        return JSONResponse({"error": e.detail}, status_code=e.status_code)

    @app.exception_handler(UndoConflict)
    async def _conflict(_r: Request, e: UndoConflict):
        return JSONResponse({"error": "conflict", "conflicts": e.conflicts}, status_code=409)

    @app.exception_handler(UndoError)
    async def _undo_error(_r: Request, e: UndoError):
        return JSONResponse({"error": str(e)}, status_code=400)

    def get_db():
        db = SM()
        try:
            yield db
        finally:
            db.close()

    Db = Depends(get_db)
    ME = S.ME

    def ok(db: Session, result=None):
        db.commit()
        return result if result is not None else {"ok": True}

    def full(db: Session, t: Task) -> dict:
        db.commit()
        db.refresh(t)
        return S.task_full(db, t)

    # ---------- общее ----------

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/api/counts")
    def counts(db: Session = Db):
        from . import planned as P

        def c(*w):
            return db.scalar(select(func.count()).select_from(Task).where(*w)) or 0

        return {
            "today": S.today(db).isoformat(),
            "day_open": sum(1 for t in S.day_plan(db)["items"] if t["state"] != "done"),
            "planned_ahead": P.count_ahead(db),
            "backlog": c(Task.state == BACKLOG, Task.kind == "task"),
            "ideas": c(Task.state == BACKLOG, Task.kind == "idea"),
            "archive": c(Task.state == ARCHIVED),
            "carry": c(Task.state == CARRY),
            "answers": len(S.waiting_answer(db)),
            "watch_bad": W.bad_count(db),
            "chains": db.scalar(select(func.count()).select_from(Chain).where(Chain.archived.is_(False))) or 0,
            "templates": db.scalar(select(func.count()).select_from(ChainTemplate)) or 0,
            "types": db.scalar(select(func.count()).select_from(TaskType)) or 0,
            "hermes_today": S.journal_stats(db),
            "proposals": db.scalar(select(func.count()).select_from(Proposal).where(Proposal.state == "pending")) or 0,
            "goals": db.scalar(select(func.count()).select_from(Goal).where(Goal.state == "active")) or 0,
            "kb": db.scalar(select(func.count()).select_from(Article)) or 0,
            "kb_pending": db.scalar(select(func.count()).select_from(Proposal).where(
                Proposal.state == "pending", Proposal.article_id.is_not(None))) or 0,
            "registries": [{"id": r.id, "name": r.name, "icon": r.icon, "count": n} for r, n in db.execute(
                select(Registry, func.count(Record.id)).outerjoin(Record, Record.registry_id == Registry.id)
                .group_by(Registry.id).order_by(Registry.pos, Registry.id))],
        }

    @app.get("/api/meta")
    def meta(db: Session = Db):
        last = db.scalar(select(func.max(Change.at)).where(Change.actor == "hermes", Change.source != "web"))
        return {"mcp": {"token_set": bool(cfg.mcp_token), "tools": len(mcp_server._tool_manager.list_tools()),
                        "last_call": S._dt(last)}, "dev": cfg.dev, "version": app_version(),
                "public": bool(cfg.public_url), "auth": {"required": auth.required}}

    # ---------- строка состояния Гермеса ----------

    from .hermes_routes import register as register_hermes

    register_hermes(app, SM, cfg, app_version())

    # ---------- чат с Гермесом, «Подтвердить», уведомления, дайджесты ----------

    from . import proposals as P
    from .chat import register as register_chat
    from .digest import KINDS, DigestSync, compose, last as last_digest, tick as digest_due
    from .hermes_client import HermesError, PINNED_VERSION
    from .notices import add as add_notice, send as send_notice, send_due
    from .reminders import tick as reminders_due

    register_chat(app, SM, cfg)

    from .registry_routes import register as register_registries

    register_registries(app, SM, cfg)

    from .goal_routes import register as register_goals

    register_goals(app, SM, cfg)

    from .kb_routes import register as register_kb

    register_kb(app, SM, cfg)

    from .balance_routes import register as register_balances

    register_balances(app, SM)

    from .watch_routes import register as register_watch

    register_watch(app, SM, dev=cfg.dev)

    from .backup import register as register_backup, tick as backup_due

    register_backup(app, SM)
    app.state.digests = DigestSync(SM, app.state.hermes, cfg.hermes_tz)

    @app.get("/api/hermes/info")
    def hermes_info(db: Session = Db):
        h = app.state.hermes
        out = {"configured": h.configured, "can_notify": h.can_notify, "ok": False, "version": None,
               "pinned": PINNED_VERSION, "error": None}
        if h.configured:
            try:
                out["version"] = h.health().get("version")
                out["ok"] = True
            except HermesError as e:
                out["error"] = e.message
        out["digests"] = {**{k: last_digest(db, k) for k in KINDS}, "goals": app.state.digests.goals(out["error"])}
        return out

    @app.get("/api/proposals")
    def proposals(state: str | None = "pending", task_id: int | None = None, db: Session = Db):
        return [P.as_dict(p) for p in P.listing(db, state or None, task_id)]

    @app.post("/api/proposals/{pid}/accept")
    def proposal_accept(pid: int, body: dict = Body(default={}), db: Session = Db):
        p = P.accept(db, pid, body.get("skip"), body.get("edits"))
        out = ok(db, P.as_dict(p))
        if any(c["tool"] == "create_goal" for c in p.changes):
            app.state.digests.run_async()
        return out

    @app.post("/api/proposals/{pid}/reject")
    def proposal_reject(pid: int, db: Session = Db):
        return ok(db, P.as_dict(P.reject(db, pid)))

    @app.get("/api/digest/{kind}")
    def digest_preview(kind: str, db: Session = Db):
        return compose(db, kind)

    @app.post("/api/digest/sync")
    def digest_sync():
        return app.state.digests.run()

    @app.post("/api/notices/test")
    def notice_test(db: Session = Db):
        n = add_notice(db, "test", "Task Hub на связи. Так Гермес пишет первым: когда шаг выполнен и можно начинать "
                                   "следующий. Отвечать сюда можно как обычно.", now=True)
        send_notice(app.state.hermes, n)
        db.commit()
        if n.sent_at is None:
            return JSONResponse({"error": n.error or "Не отправилось"}, status_code=502)
        return {"ok": True, "sent_at": S._dt(n.sent_at)}

    @app.post("/api/items/{item_id}/to-hermes")
    async def item_to_hermes(item_id: int):
        """«Гермесу» после «Подтвердить»: пункт отдаётся Гермесу, и он получает его в чате задачи."""
        from fastapi import HTTPException

        from .models import ChecklistItem

        with SM() as db:
            it = db.get(ChecklistItem, item_id)
            if it is None:
                raise HTTPException(404, "Пункт не найден")
            if it.done:
                raise HTTPException(400, "Пункт уже выполнен")
            task_id = it.task_id
            # название — для читаемости в чате: одна строка, без кавычек-ёлочек, не длиннее 80 знаков
            name = " ".join(it.text.replace("«", "").replace("»", "").split())[:80]
        if not app.state.hermes.configured:
            raise HTTPException(409, "Гермес не подключён к Task Hub")
        run = await app.state.chat_start(f"task:{task_id}", f"Возьми пункт чек-листа «{name}» (item_id={item_id}): "
                                                  "сделай, что можешь сам, отметь его и запиши «Что сделано». "
                                                  "Если нужно моё решение — спроси.")
        with SM() as db:
            S.update_item(db, ME, item_id, assignee="hermes")
            db.commit()
        return {"ok": True, "session_id": run.session_id}

    # ---------- день ----------

    @app.get("/api/day")
    def day(d: date | None = None, db: Session = Db):
        from . import goals as G
        from . import hours as H

        out = S.day_plan(db, d)
        out["hours"] = H.view(db, out)
        G.mark_items(db, out["items"])
        # цель дня и её предложения — только на сегодня (1.8.1)
        is_today = out["day"] == out["today"]
        out["goal"] = G.strip(db) if is_today else None
        out["goal_proposals"] = G.proposals_for_day(db) if is_today else []
        return out

    @app.get("/api/calendar")
    def calendar(start: date, end: date, db: Session = Db):
        """«Запланированные»: задачи и платежи по дням за диапазон (до 62 дней) и блок «Впереди»."""
        from . import goals as G
        from . import planned as P

        out = P.calendar(db, start, end)
        seen: dict[int, dict] = {}
        for v in out["days"].values():
            for t in v["items"]:
                seen[t["id"]] = t
        G.mark_items(db, list(seen.values()))
        return out

    @app.post("/api/carry/resolve-all")
    def carry_all(body: dict = Body(...), db: Session = Db):
        n = S.resolve_all_carry(db, ME, body.get("to", ""))
        return ok(db, {"moved": n})

    # ---------- задачи ----------

    @app.get("/api/tasks")
    def tasks(state: str | None = None, kind: str | None = None, q: str | None = None, chain_id: int | None = None,
              answer: bool = False, db: Session = Db):
        if answer:  # «Жду ответа»
            return S.briefs(db, S.waiting_answer(db))
        return S.briefs(db, S.list_tasks(db, state, kind, q, chain_id))

    @app.post("/api/tasks")
    def task_create(body: dict = Body(...), db: Session = Db):
        from .planned import check_not_past

        check_not_past(db, body.get("day"))
        return full(db, S.call_with(S.create_task, db, ME, body=body))

    @app.post("/api/tasks/bulk")
    def tasks_bulk(body: dict = Body(...), db: Session = Db):
        """Вставленный список: все задачи — одно действие, «Отменить» убирает их разом."""
        from .planned import check_not_past

        rows = body.get("tasks")
        for r in rows if isinstance(rows, list) else []:
            if isinstance(r, dict):
                check_not_past(db, r.get("day"))
        ids = [t.id for t in S.create_tasks(db, ME, rows)]
        return ok(db, {"ids": ids})

    @app.post("/api/tasks/reorder")
    def task_reorder(body: dict = Body(...), db: Session = Db):
        S.reorder(db, ME, body.get("ids", []))
        return ok(db)

    @app.get("/api/tasks/{task_id}")
    def task_get(task_id: int, db: Session = Db):
        return S.task_full(db, S.get_task(db, task_id))

    @app.patch("/api/tasks/{task_id}")
    def task_patch(task_id: int, body: dict = Body(...), db: Session = Db):
        from .planned import check_not_past

        if "day" in body:
            check_not_past(db, body.get("day"))
        return full(db, S.call_with(S.update_task, db, ME, task_id, body=body))

    @app.post("/api/tasks/{task_id}/complete")
    def task_complete(task_id: int, body: dict = Body(default={}), db: Session = Db):
        t, freed = S.complete_task(db, ME, task_id, bool(body.get("force")))
        d = full(db, t)
        d["freed"] = [{"id": f.id, "title": f.title} for f in freed]
        n = S.next_of(db, t) if t.repeat else None
        d["next"] = {"id": n.id, "day": n.day.isoformat()} if n is not None and n.day else None
        return d

    @app.post("/api/tasks/{task_id}/repeat")
    def task_repeat(task_id: int, body: dict = Body(...), db: Session = Db):
        return full(db, S.set_repeat(db, ME, task_id, body.get("repeat")))

    @app.post("/api/tasks/{task_id}/skip")
    def task_skip(task_id: int, db: Session = Db):
        return full(db, S.skip_repeat(db, ME, task_id))

    @app.post("/api/tasks/{task_id}/wait")
    def task_wait(task_id: int, body: dict = Body(...), db: Session = Db):
        return full(db, S.wait_answer(db, ME, task_id, body.get("until"), body.get("who")))

    @app.post("/api/tasks/{task_id}/answered")
    def task_answered(task_id: int, db: Session = Db):
        return full(db, S.answered(db, ME, task_id))

    @app.post("/api/tasks/{task_id}/reopen")
    def task_reopen(task_id: int, db: Session = Db):
        return full(db, S.reopen_task(db, ME, task_id))

    @app.post("/api/tasks/{task_id}/plan")
    def task_plan(task_id: int, body: dict = Body(...), db: Session = Db):
        was = S.get_task(db, task_id).day
        t = S.plan_task(db, ME, task_id, body.get("day"), body.get("part"), body.get("time"))
        return {**full(db, t), "rest": CH.rest(db, t, was)}  # шаг цепочки: сколько ещё сдвинуть вслед за ним

    @app.post("/api/tasks/{task_id}/backlog")
    def task_backlog(task_id: int, db: Session = Db):
        return full(db, S.move_to_backlog(db, ME, task_id))

    @app.post("/api/tasks/{task_id}/archive")
    def task_archive(task_id: int, db: Session = Db):
        return full(db, S.archive_task(db, ME, task_id))

    @app.delete("/api/tasks/{task_id}")
    def task_delete(task_id: int, db: Session = Db):
        S.delete_task(db, ME, task_id)
        return ok(db)

    @app.post("/api/tasks/{task_id}/items")
    def item_add(task_id: int, body: dict = Body(...), db: Session = Db):
        S.call_with(S.add_item, db, ME, task_id, body=body)
        return full(db, S.get_task(db, task_id))

    @app.post("/api/tasks/{task_id}/comments")
    def comment_add(task_id: int, body: dict = Body(...), db: Session = Db):
        S.add_comment(db, ME, task_id, body.get("text", ""))
        return full(db, S.get_task(db, task_id))

    @app.patch("/api/items/{item_id}")
    def item_patch(item_id: int, bg: BackgroundTasks, body: dict = Body(...), db: Session = Db):
        old = db.get(ChecklistItem, item_id)
        was = (old.done_note or "").strip() if old else ""
        it = S.call_with(S.update_item, db, ME, item_id, body=body)
        out = full(db, S.get_task(db, it.task_id))
        note = str(body.get("done_note") or "").strip()
        if (note and note != was and app.state.hermes.configured
                and db.scalar(select(Registry.id).limit(1)) is not None):
            bg.add_task(app.state.chat_after_done_note, it.task_id, item_id)
        return out

    @app.post("/api/items/{item_id}/check")
    def item_check(item_id: int, body: dict = Body(default={}), db: Session = Db):
        it = S.check_item(db, ME, item_id, bool(body.get("done", True)))
        return full(db, S.get_task(db, it.task_id))

    @app.delete("/api/items/{item_id}")
    def item_delete(item_id: int, db: Session = Db):
        task_id = S._get(db, S.ChecklistItem, item_id, "Пункт").task_id
        S.delete_item(db, ME, item_id)
        return full(db, S.get_task(db, task_id))

    @app.delete("/api/comments/{comment_id}")
    def comment_delete(comment_id: int, db: Session = Db):
        S.delete_comment(db, ME, comment_id)
        return ok(db)

    # ---------- связи ----------

    @app.post("/api/links")
    def link_add(body: dict = Body(...), db: Session = Db):
        l = S.link_tasks(db, ME, int(body["blocker_id"]), int(body["blocked_id"]), bool(body.get("hard", True)))
        return ok(db, {"id": l.id})

    @app.delete("/api/links/{link_id}")
    def link_delete(link_id: int, db: Session = Db):
        S.unlink(db, ME, link_id)
        return ok(db)

    # ---------- типы ----------

    @app.get("/api/types")
    def types(db: Session = Db):
        return [S.type_dict(db, t) for t in db.scalars(select(TaskType).order_by(TaskType.name))]

    @app.post("/api/types")
    def type_create(body: dict = Body(...), db: Session = Db):
        t = S.call_with(S.create_type, db, ME, body=body)
        db.commit()
        return S.type_dict(db, t)

    @app.get("/api/types/{type_id}")
    def type_get(type_id: int, db: Session = Db):
        return S.type_dict(db, S._get(db, TaskType, type_id, "Тип задачи"))

    @app.patch("/api/types/{type_id}")
    def type_patch(type_id: int, body: dict = Body(...), db: Session = Db):
        t = S.call_with(S.update_type, db, ME, type_id, body=body)
        db.commit()
        return S.type_dict(db, t)

    @app.get("/api/types/{type_id}/hints")
    def type_hints(type_id: int, db: Session = Db):
        return S.hint_versions(db, type_id)

    @app.delete("/api/types/{type_id}")
    def type_delete(type_id: int, db: Session = Db):
        S.delete_type(db, ME, type_id)
        return ok(db)

    # ---------- шаблоны ----------

    @app.get("/api/templates")
    def templates(db: Session = Db):
        return sorted((S.template_dict(db, t) for t in db.scalars(select(ChainTemplate))), key=lambda x: (-x["runs"], x["name"]))

    @app.post("/api/templates")
    def template_create(body: dict = Body(...), db: Session = Db):
        t = S.call_with(S.create_template, db, ME, body=body)
        db.commit()
        return S.template_dict(db, t)

    @app.get("/api/templates/{template_id}")
    def template_get(template_id: int, db: Session = Db):
        return S.template_dict(db, S._get(db, ChainTemplate, template_id, "Шаблон"))

    @app.put("/api/templates/{template_id}")
    def template_put(template_id: int, body: dict = Body(...), db: Session = Db):
        t = S.call_with(S.update_template, db, ME, template_id, body=body)
        db.commit()
        db.refresh(t)
        return S.template_dict(db, t)

    @app.delete("/api/templates/{template_id}")
    def template_delete(template_id: int, db: Session = Db):
        S.delete_template(db, ME, template_id)
        return ok(db)

    @app.get("/api/templates/{template_id}/preview")
    def template_preview(template_id: int, start: date, n: str | None = None, db: Session = Db):
        return S.preview_template(db, template_id, start, n)

    @app.post("/api/templates/{template_id}/run")
    def template_run(template_id: int, body: dict = Body(...), db: Session = Db):
        ch = S.run_template(db, ME, template_id, body.get("start"), body.get("name", ""), body.get("n"),
                            body.get("milestone_id"))
        db.commit()
        db.refresh(ch)
        return S.chain_dict(db, ch)

    # ---------- цепочки ----------

    @app.get("/api/chains")
    def chains(archived: bool = False, db: Session = Db):
        return [S.chain_dict(db, c, with_steps=False) for c in S.list_chains(db, archived)]

    @app.post("/api/chains")
    def chain_create(body: dict = Body(...), db: Session = Db):
        ch = S.create_chain(db, ME, body.get("name", ""), [int(i) for i in body.get("task_ids", [])],
                            bool(body.get("hard", True)))
        db.commit()
        db.refresh(ch)
        return S.chain_dict(db, ch)

    @app.get("/api/chains/{chain_id}")
    def chain_get(chain_id: int, db: Session = Db):
        from . import goals as G
        from . import registries as R

        return {**S.chain_dict(db, S._get(db, Chain, chain_id, "Цепочка")),
                "milestones": G.chain_milestones(db, chain_id), "records": R.chain_records(db, chain_id)}

    @app.patch("/api/chains/{chain_id}")
    def chain_rename(chain_id: int, body: dict = Body(...), db: Session = Db):
        ch = S.rename_chain(db, ME, chain_id, body.get("name", ""))
        db.commit()
        return S.chain_dict(db, ch)

    @app.post("/api/chains/{chain_id}/add")
    def chain_add(chain_id: int, body: dict = Body(...), db: Session = Db):
        ch = S.add_to_chain(db, ME, chain_id, int(body["task_id"]), bool(body.get("hard", True)))
        db.commit()
        db.refresh(ch)
        return S.chain_dict(db, ch)

    @app.post("/api/chains/{chain_id}/archive")
    def chain_archive(chain_id: int, body: dict = Body(default={}), db: Session = Db):
        ch = S.archive_chain(db, ME, chain_id, bool(body.get("archived", True)))
        db.commit()
        return S.chain_dict(db, ch)

    @app.get("/api/chains/{chain_id}/shift")
    def chain_shift_plan(chain_id: int, days: int | None = None, to: date | None = None, after: int | None = None,
                         from_task: int | None = Query(None, alias="from"), db: Session = Db):
        return CH.shift_plan(db, chain_id, from_task, days, to, after)

    @app.post("/api/chains/{chain_id}/shift")
    def chain_shift(chain_id: int, body: dict = Body(...), db: Session = Db):
        out = CH.shift(db, ME, chain_id, body.get("from"), body.get("days"), body.get("to"), body.get("after"), body.get("join"))
        db.commit()
        return out

    @app.get("/api/chains/{chain_id}/template")
    def chain_template_draft(chain_id: int, db: Session = Db):
        return CH.draft(db, chain_id)

    @app.post("/api/chains/{chain_id}/template")
    def chain_template(chain_id: int, body: dict = Body(...), db: Session = Db):
        t = CH.make_template(db, ME, chain_id, body.get("name", ""), body.get("days", "plan"), body.get("titles"), bool(body.get("n")))
        db.commit()
        db.refresh(t)
        return S.template_dict(db, t)

    # ---------- журнал ----------

    @app.get("/api/journal")
    def journal(actor: str | None = None, source: str | None = None, task_id: int | None = None,
                days: int | None = None, db: Session = Db):
        return S.journal(db, actor, source, task_id, days)

    @app.post("/api/journal/{group_id}/undo")
    def journal_undo(group_id: str, body: dict = Body(default={}), db: Session = Db):
        g = undo_group(db, group_id, "me", "web", bool(body.get("force")), tool="journal.undo")
        return ok(db, {"group_id": g})

    # ---------- настройки ----------

    @app.get("/api/settings")
    def settings(db: Session = Db):
        return S.get_settings(db)

    @app.patch("/api/settings")
    def settings_patch(body: dict = Body(...), db: Session = Db):
        st = S.update_settings(db, ME, body)
        db.commit()
        if {"tz", "carry_at"} & set(body):
            schedule()
        if {"tz", "digest_morning", "goal_push"} & set(body):  # от них зависит задание Гермеса «Цели»
            app.state.digests.run_async()
        return st

    # ---------- режим разработки: часы и перенос для e2e ----------

    if cfg.dev:
        @app.post("/api/dev/today")
        def dev_today(body: dict = Body(...), db: Session = Db):
            d = body.get("day")
            clock.set_today(S.tzinfo(db), date.fromisoformat(d) if d else None, body.get("time"))
            n = S.run_carry(db)
            db.commit()
            return {"today": S.today(db).isoformat(), "carried": n}

        @app.post("/api/dev/tick")
        def dev_tick(db: Session = Db):
            """Только в разработке: проход «платежей» сейчас (в сценариях планировщик выключен)."""
            from .registries import tick

            r = tick(db)
            db.commit()
            return r

        @app.post("/api/dev/notices")
        def dev_notices():
            """Только в разработке: проход дайджестов и напоминаний сейчас."""
            notices_tick()
            return {"ok": True}

        @app.post("/api/dev/reset")
        def dev_reset(body: dict = Body(default={}), db: Session = Db):
            from .seed import seed_demo, wipe

            clock.set_today(S.tzinfo(db), None)
            wipe(db)
            if body.get("demo"):
                seed_demo(db)
            W.ensure_own(db)
            db.commit()
            return {"ok": True}

    # ---------- фронтенд ----------

    mimetypes.add_type("application/manifest+json", ".webmanifest")  # описание приложения для значка на телефоне
    static: Path = cfg.static_dir
    if (static / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse({"error": "Нет такого адреса"}, status_code=404)
        f = static / path
        if path and f.is_file() and static in f.resolve().parents:
            return FileResponse(f)
        index = static / "index.html"
        if index.is_file():
            # значок на телефоне открывает страницу из запаса браузера: старая страница просила бы файлы, которых
            # после обновления уже нет. no-cache — каждый раз спрашивать у службы, это около килобайта
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return JSONResponse({"error": "Фронтенд не собран"}, status_code=404)

    return app
