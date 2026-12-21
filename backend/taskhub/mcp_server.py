"""MCP-сервер для Гермеса. Инструменты вызывают те же сервисы, что и веб, от имени actor=hermes, source=mcp,
поэтому каждое действие Гермеса попадает в журнал и откатывается."""
from __future__ import annotations

import hmac
import json
from datetime import timedelta

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.streamable_http_manager import StreamableHTTPASGIApp
from mcp.server.transport_security import TransportSecuritySettings
from sqlalchemy import select
from starlette.routing import Route

from . import services as S
from .history import UndoConflict, UndoError, undo_group
from .models import CARRY, Chain, ChainTemplate, TaskType

INSTRUCTIONS = """Task Hub — личная система задач пользователя (конвейер: прокси → аккаунты → регистрация → прогрев →
постинг). Даты — ГГГГ-ММ-ДД, части дня: morning (утро), day (день), evening (вечер). Всё, что вы меняете, пишется
в журнал с пометкой «Гермес» и может быть откачено пользователем. Удалять нельзя — только в беклог или архив.
Пункты чек-листа с hermes_can=true можно взять себе только после «Подтвердить» пользователя."""


class TokenGate:
    """Пропускает к MCP только запросы с заголовком Authorization: Bearer <TASKHUB_MCP_TOKEN>."""

    def __init__(self, app, token: str):
        self.app, self.token = app, token

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
            got = headers.get("authorization", "")
            if not self.token or not hmac.compare_digest(got.encode(), f"Bearer {self.token}".encode()):
                msg = "MCP token is not configured" if not self.token else "Unauthorized"
                body = json.dumps({"error": msg}).encode()
                await send({"type": "http.response.start", "status": 401,
                            "headers": [(b"content-type", b"application/json"), (b"www-authenticate", b"Bearer")]})
                await send({"type": "http.response.body", "body": body})
                return
        await self.app(scope, receive, send)


def build_mcp(SM, cfg):
    mcp = MCPServer(name="taskhub", instructions=INSTRUCTIONS, log_level="WARNING")

    def run(tool: str, fn):
        who = S.Who("hermes", "mcp", tool)
        with SM() as db:
            try:
                out = fn(db, who)
                db.commit()
                return out
            except S.ServiceError as e:
                db.rollback()
                raise ToolError(e.message) from e

    def brief(db, t):
        return S.task_brief(db, t, S._waiting_map(db, [t.id]).get(t.id))

    # ---------- чтение ----------

    @mcp.tool(description="План дня: задачи по частям дня, что ждёт, что готово, и список переносов. day — ГГГГ-ММ-ДД, "
                          "по умолчанию сегодня в часовом поясе пользователя.")
    def day_plan(day: str | None = None) -> dict:
        return run("day_plan", lambda db, w: S.day_plan(db, S._day(day)))

    @mcp.tool(description="Список задач. state: backlog | planned | done | carry | archived; kind: task | idea; "
                          "q — поиск по названию.")
    def list_tasks(state: str | None = None, kind: str | None = None, q: str | None = None,
                   chain_id: int | None = None) -> list[dict]:
        return run("list_tasks", lambda db, w: S.briefs(db, S.list_tasks(db, state, kind, q, chain_id, limit=100)))

    @mcp.tool(description="Карточка задачи: подсказка, чек-лист с подпунктами и «Что сделано», связи, цепочка, "
                          "комментарии.")
    def get_task(task_id: int) -> dict:
        return run("get_task", lambda db, w: S.task_full(db, S.get_task(db, task_id)))

    @mcp.tool(description="Задачи в «Переносах» — не закрытые вовремя, ждут решения.")
    def list_carry() -> list[dict]:
        return run("list_carry", lambda db, w: S.briefs(db, S.list_tasks(db, state=CARRY)))

    @mcp.tool(description="Типы задач: подсказка, чек-лист по умолчанию, оценка.")
    def list_types() -> list[dict]:
        return run("list_types", lambda db, w: [S.type_dict(db, t) for t in db.scalars(select(TaskType))])

    @mcp.tool(description="Шаблоны цепочек и их шаги.")
    def list_templates() -> list[dict]:
        return run("list_templates", lambda db, w: [S.template_dict(db, t) for t in db.scalars(select(ChainTemplate))])

    @mcp.tool(description="Цепочки (связанные задачи, показанные шагами) с прогрессом.")
    def list_chains(archived: bool = False) -> list[dict]:
        return run("list_chains", lambda db, w: [S.chain_dict(db, c, False) for c in S.list_chains(db, archived)])

    @mcp.tool(description="Цепочка по шагам: что готово, что текущее, что ждёт.")
    def get_chain(chain_id: int) -> dict:
        return run("get_chain", lambda db, w: S.chain_dict(db, S._get(db, Chain, chain_id, "Цепочка")))

    @mcp.tool(description="Журнал изменений (группами). actor: me | hermes | system. У каждой группы group_id "
                          "для undo.")
    def journal(actor: str | None = None, task_id: int | None = None, days: int | None = 7) -> list[dict]:
        return run("journal", lambda db, w: S.journal(db, actor, None, task_id, days, limit=50))

    @mcp.tool(description="Настройки пользователя: часовой пояс, части дня, дайджесты, тихие часы, настойчивость.")
    def get_settings() -> dict:
        return run("get_settings", lambda db, w: S.get_settings(db))

    # ---------- изменения ----------

    @mcp.tool(description="Создать задачу (или идею: kind=idea). Без day — в беклог. type_id подставит подсказку, "
                          "чек-лист и оценку типа.")
    def create_task(title: str = "", day: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, type_id: int | None = None, kind: str = "task",
                    tag: str | None = None, until_day: str | None = None) -> dict:
        return run("create_task", lambda db, w: brief(db, S.create_task(
            db, w, title, kind, day, until_day, part, time, estimate_min, type_id, tag)))

    @mcp.tool(description="Изменить поля задачи: title, part, time, estimate_min, tag, hint, day, until_day, type_id.")
    def update_task(task_id: int, title: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, tag: str | None = None, hint: str | None = None,
                    day: str | None = None, until_day: str | None = None, type_id: int | None = None) -> dict:
        fields = {k: v for k, v in dict(title=title, part=part, time=time, estimate_min=estimate_min, tag=tag, hint=hint,
                                        day=day, until_day=until_day, type_id=type_id).items() if v is not None}
        if not fields:
            raise ToolError("Нечего менять")
        return run("update_task", lambda db, w: brief(db, S.update_task(db, w, task_id, **fields)))

    @mcp.tool(description="Отметить задачу готовой. Если она ждёт другую по жёсткой связи — откажет. В ответе — "
                          "задачи, которые перестали ждать.")
    def complete_task(task_id: int) -> dict:
        def f(db, w):
            t, freed = S.complete_task(db, w, task_id)
            return {"task": brief(db, t), "freed": [{"id": x.id, "title": x.title} for x in freed]}

        return run("complete_task", f)

    @mcp.tool(description="Вернуть выполненную задачу в работу.")
    def reopen_task(task_id: int) -> dict:
        return run("reopen_task", lambda db, w: brief(db, S.reopen_task(db, w, task_id)))

    @mcp.tool(description="Запланировать задачу на дату (и часть дня). Так же разбираются переносы.")
    def plan_task(task_id: int, day: str, part: str | None = None, time: str | None = None) -> dict:
        return run("plan_task", lambda db, w: brief(db, S.plan_task(db, w, task_id, day, part, time)))

    @mcp.tool(description="Вернуть задачу в беклог (без даты).")
    def move_to_backlog(task_id: int) -> dict:
        return run("move_to_backlog", lambda db, w: brief(db, S.move_to_backlog(db, w, task_id)))

    @mcp.tool(description="Убрать задачу в архив.")
    def archive_task(task_id: int) -> dict:
        return run("archive_task", lambda db, w: brief(db, S.archive_task(db, w, task_id)))

    @mcp.tool(description="Разобрать перенос: action = today | tomorrow | date (нужен day) | backlog | archive.")
    def resolve_carry(task_id: int, action: str, day: str | None = None) -> dict:
        def f(db, w):
            t = S.get_task(db, task_id)
            if t.state != CARRY:
                raise S.ServiceError("Задача не в «Переносах»")
            if action == "today":
                return brief(db, S.plan_task(db, w, task_id, S.today(db)))
            if action == "tomorrow":
                return brief(db, S.plan_task(db, w, task_id, S.today(db) + timedelta(days=1)))
            if action == "date":
                return brief(db, S.plan_task(db, w, task_id, day))
            if action == "backlog":
                return brief(db, S.move_to_backlog(db, w, task_id))
            if action == "archive":
                return brief(db, S.archive_task(db, w, task_id))
            raise S.ServiceError("action: today, tomorrow, date, backlog или archive")

        return run("resolve_carry", f)

    @mcp.tool(description="Добавить пункт чек-листа. parent_id — сделать подпунктом (один уровень).")
    def add_checklist_item(task_id: int, text: str, parent_id: int | None = None, estimate_min: int | None = None) -> dict:
        def f(db, w):
            it = S.add_item(db, w, task_id, text, parent_id, estimate_min)
            return {"id": it.id, "text": it.text, "parent_id": it.parent_id}

        return run("add_checklist_item", f)

    @mcp.tool(description="Отметить пункт чек-листа (done=false — снять отметку).")
    def check_item(item_id: int, done: bool = True) -> dict:
        def f(db, w):
            it = S.check_item(db, w, item_id, done)
            return {"id": it.id, "done": it.done}

        return run("check_item", f)

    @mcp.tool(description="Записать «Что сделано» к пункту чек-листа.")
    def add_done_note(item_id: int, text: str) -> dict:
        def f(db, w):
            it = S.update_item(db, w, item_id, done_note=text)
            return {"id": it.id, "done_note": it.done_note}

        return run("add_done_note", f)

    @mcp.tool(description="Комментарий к задаче от Гермеса.")
    def add_comment(task_id: int, text: str) -> dict:
        def f(db, w):
            c = S.add_comment(db, w, task_id, text)
            return {"id": c.id}

        return run("add_comment", f)

    @mcp.tool(description="Связать задачи: blocker блокирует blocked. hard=false — мягкая связь (можно раньше, "
                          "с предупреждением).")
    def link_tasks(blocker_id: int, blocked_id: int, hard: bool = True) -> dict:
        def f(db, w):
            l = S.link_tasks(db, w, blocker_id, blocked_id, hard)
            return {"id": l.id}

        return run("link_tasks", f)

    @mcp.tool(description="Запустить шаблон цепочки на дату: создаст цепочку name и задачу на каждый шаг со связями. "
                          "n подставится вместо {N} (например, число аккаунтов).")
    def run_template(template_id: int, start: str, name: str, n: int | None = None) -> dict:
        def f(db, w):
            ch = S.run_template(db, w, template_id, start, name, n)
            db.flush()
            db.refresh(ch)
            return S.chain_dict(db, ch)

        return run("run_template", f)

    @mcp.tool(description="Откатить действие из журнала по group_id. Если поле с тех пор меняли — вернёт список "
                          "конфликтов; откат с force=true только после согласия пользователя.")
    def undo(group_id: str, force: bool = False) -> dict:
        with SM() as db:
            try:
                g = undo_group(db, group_id, "hermes", "mcp", force, tool="undo")
                db.commit()
                return {"ok": True, "group_id": g}
            except UndoConflict as e:
                db.rollback()
                return {"ok": False, "conflicts": e.conflicts}
            except UndoError as e:
                db.rollback()
                raise ToolError(str(e)) from e

    mcp.streamable_http_app(
        streamable_http_path="/mcp", stateless_http=True, json_response=True,
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=["127.0.0.1:*", "localhost:*", "127.0.0.1", "localhost", "testserver", *cfg.allowed_hosts],
            allowed_origins=["http://127.0.0.1:*", "http://localhost:*"],
        ),
    )
    asgi = TokenGate(StreamableHTTPASGIApp(mcp.session_manager), cfg.mcp_token)
    route = Route("/mcp", endpoint=asgi, methods=["GET", "POST", "DELETE"])
    return route, mcp
