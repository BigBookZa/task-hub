"""MCP-сервер для Гермеса. Инструменты вызывают те же сервисы, что и веб, от имени actor=hermes, source=mcp,
поэтому каждое действие Гермеса попадает в журнал и откатывается."""
from __future__ import annotations

import hmac
import json

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.streamable_http_manager import StreamableHTTPASGIApp
from mcp.server.transport_security import TransportSecuritySettings
from sqlalchemy import select
from starlette.routing import Route

from . import digest as D
from . import ops as O
from . import proposals as P
from . import services as S
from .history import UndoConflict, UndoError, undo_group
from . import registries as R
from .models import CARRY, Chain, ChainTemplate, Record, Registry, TaskType

INSTRUCTIONS = """Task Hub — личная система задач пользователя (конвейер: прокси → аккаунты → регистрация → прогрев →
постинг). Даты — ГГГГ-ММ-ДД, части дня: morning (утро), day (день), evening (вечер). Всё, что вы меняете, пишется
в журнал с пометкой «Гермес» и может быть откачено пользователем. Удалять нельзя — только в беклог или архив.
Много изменений сразу (больше лимита из get_settings: hermes_bulk_limit), разбиение задачи на шаги и архив —
не делайте сами, а соберите в одно предложение propose_changes: пользователь увидит карточку и нажмёт
«Подтвердить» — тогда всё применится одной группой. Пункты чек-листа с assignee=hermes пользователь отдал вам:
сделайте, что можете, отметьте и запишите «Что сделано». Отвечайте по-русски.

Свои реестры (Аккаунты, Прокси, Оплаты и другие) — таблицы пользователя: list_registries, find_records,
get_record. Одну запись можно изменить самому (create_record, update_record, mark_paid) — пользователь откатит
из журнала. Больше одной записи за раз, удаление записей, новый реестр или поле — только через propose_changes
(действия create_record, update_record, delete_record, mark_paid, create_registry, add_field). Пользователь
сказал «оплатил VPS» — найдите запись в реестре с оплатами и вызовите mark_paid: дата сдвинется на следующий
период. Паролей, кодов и cookie в реестрах нет и не должно быть — не записывайте их."""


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

    # ---------- изменения (тела — в ops.py, их же применяет «Подтвердить») ----------

    @mcp.tool(description="Создать задачу (или идею: kind=idea). Без day — в беклог. type_id подставит подсказку, "
                          "чек-лист и оценку типа.")
    def create_task(title: str = "", day: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, type_id: int | None = None, kind: str = "task",
                    tag: str | None = None, until_day: str | None = None) -> dict:
        return run("create_task", lambda db, w: O.create_task(db, w, title, day, part, time, estimate_min, type_id,
                                                              kind, tag, until_day))

    @mcp.tool(description="Изменить поля задачи: title, part, time, estimate_min, tag, hint, day, until_day, type_id.")
    def update_task(task_id: int, title: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, tag: str | None = None, hint: str | None = None,
                    day: str | None = None, until_day: str | None = None, type_id: int | None = None) -> dict:
        return run("update_task", lambda db, w: O.update_task(db, w, task_id, title, part, time, estimate_min, tag, hint,
                                                              day, until_day, type_id))

    @mcp.tool(description="Отметить задачу готовой. Если она ждёт другую по жёсткой связи — откажет. В ответе — "
                          "задачи, которые перестали ждать.")
    def complete_task(task_id: int) -> dict:
        return run("complete_task", lambda db, w: O.complete_task(db, w, task_id))

    @mcp.tool(description="Вернуть выполненную задачу в работу.")
    def reopen_task(task_id: int) -> dict:
        return run("reopen_task", lambda db, w: O.reopen_task(db, w, task_id))

    @mcp.tool(description="Запланировать задачу на дату (и часть дня). Так же разбираются переносы.")
    def plan_task(task_id: int, day: str, part: str | None = None, time: str | None = None) -> dict:
        return run("plan_task", lambda db, w: O.plan_task(db, w, task_id, day, part, time))

    @mcp.tool(description="Вернуть задачу в беклог (без даты).")
    def move_to_backlog(task_id: int) -> dict:
        return run("move_to_backlog", lambda db, w: O.move_to_backlog(db, w, task_id))

    @mcp.tool(description="Убрать задачу в архив.")
    def archive_task(task_id: int) -> dict:
        return run("archive_task", lambda db, w: O.archive_task(db, w, task_id))

    @mcp.tool(description="Разобрать перенос: action = today | tomorrow | date (нужен day) | backlog | archive.")
    def resolve_carry(task_id: int, action: str, day: str | None = None) -> dict:
        return run("resolve_carry", lambda db, w: O.resolve_carry(db, w, task_id, action, day))

    @mcp.tool(description="Добавить пункт чек-листа. parent_id — сделать подпунктом (один уровень).")
    def add_checklist_item(task_id: int, text: str, parent_id: int | None = None, estimate_min: int | None = None) -> dict:
        return run("add_checklist_item", lambda db, w: O.add_checklist_item(db, w, task_id, text, parent_id, estimate_min))

    @mcp.tool(description="Отметить пункт чек-листа (done=false — снять отметку).")
    def check_item(item_id: int, done: bool = True) -> dict:
        return run("check_item", lambda db, w: O.check_item(db, w, item_id, done))

    @mcp.tool(description="Записать «Что сделано» к пункту чек-листа.")
    def add_done_note(item_id: int, text: str) -> dict:
        return run("add_done_note", lambda db, w: O.add_done_note(db, w, item_id, text))

    @mcp.tool(description="Комментарий к задаче от Гермеса.")
    def add_comment(task_id: int, text: str) -> dict:
        return run("add_comment", lambda db, w: O.add_comment(db, w, task_id, text))

    @mcp.tool(description="Связать задачи: blocker блокирует blocked. hard=false — мягкая связь (можно раньше, "
                          "с предупреждением).")
    def link_tasks(blocker_id: int, blocked_id: int, hard: bool = True) -> dict:
        return run("link_tasks", lambda db, w: O.link_tasks(db, w, blocker_id, blocked_id, hard))

    @mcp.tool(description="Запустить шаблон цепочки на дату: создаст цепочку name и задачу на каждый шаг со связями. "
                          "n подставится вместо {N} (например, число аккаунтов).")
    def run_template(template_id: int, start: str, name: str, n: int | None = None) -> dict:
        return run("run_template", lambda db, w: O.run_template(db, w, template_id, start, name, n))

    # ---------- свои реестры ----------

    @mcp.tool(description="Свои реестры пользователя: название, число записей, поля (название, тип, значения "
                          "списка, на какой реестр ссылается).")
    def list_registries() -> dict:
        def f(db, w):
            out = []
            for r in db.scalars(select(Registry).order_by(Registry.pos, Registry.id)):
                d = R.reg_brief(db, r)
                d["fields"] = [{"name": x.name, "kind": x.kind, **({"values": [o["v"] for o in x.opts["values"]]}
                                                                   if x.kind == "status" else {}),
                                **({"registry": (db.get(Registry, x.opts.get("registry_id")) or r).name}
                                   if x.kind == "ref" else {})} for x in R.fields_of(db, r.id)]
                out.append(d)
            return {"registries": out}

        return run("list_registries", f)

    @mcp.tool(description="Найти записи реестра (registry — название или id). q — поиск по тексту всех полей; "
                          "where — {поле: значение} точное совпадение. Значения — по названиям полей.")
    def find_records(registry: str, q: str | None = None, where: dict | None = None, limit: int = 50) -> dict:
        def f(db, w):
            reg = R.find_registry(db, registry)
            fields = R.fields_of(db, reg.id)
            flt = [{"field_id": R.resolve_field(fields, k).id, "op": "eq", "value": v} for k, v in (where or {}).items()]
            res = R.list_records(db, reg.id, flt, q or "")
            recs = {x.id: x for x in db.scalars(select(Record).where(Record.id.in_([r["id"] for r in res["rows"][:limit]])))}
            return {"registry": reg.name, "total": res["total"], "found": res["count"],
                    "records": [R.values_by_name(fields, recs[r["id"]], db) for r in res["rows"][:max(1, min(limit, 200))]]}

        return run("find_records", f)

    @mcp.tool(description="Запись реестра по id: значения по названиям полей и последние изменения.")
    def get_record(record_id: int) -> dict:
        def f(db, w):
            rec = R.get_record(db, record_id)
            return {**O._rec_out(db, rec), "history": [h["summary"] for h in R.record_history(db, record_id, 10)]}

        return run("get_record", f)

    @mcp.tool(description="Добавить ОДНУ запись в реестр. values — {название поля: значение}; для ссылки на запись — "
                          "её название, для списка — одно из значений. Несколько записей — через propose_changes.")
    def create_record(registry: str, values: dict) -> dict:
        return run("create_record", lambda db, w: O.create_record(db, w, registry, values))

    @mcp.tool(description="Изменить ОДНУ запись: values — {название поля: новое значение}, пустая строка очищает. "
                          "Несколько записей — через propose_changes.")
    def update_record(record_id: int, values: dict) -> dict:
        return run("update_record", lambda db, w: O.update_record(db, w, record_id, values))

    @mcp.tool(description="«Оплачено» у записи с датой оплаты: дата сдвигается на следующий период (месяц, год…), "
                          "задача «Оплатить …» закрывается. Пользователь сможет откатить.")
    def mark_paid(record_id: int) -> dict:
        return run("mark_paid", lambda db, w: O.mark_paid(db, w, record_id))

    # ---------- «Подтвердить» и дайджест ----------

    @mcp.tool(description="Предложить изменения на «Подтвердить»: ничего не меняет, пока пользователь не нажмёт "
                          "кнопку. changes — список {tool, args, label}: tool — одно из изменяющих действий Task Hub "
                          "(create_task, update_task, complete_task, plan_task, move_to_backlog, archive_task, "
                          "resolve_carry, add_checklist_item, check_item, add_done_note, add_comment, link_tasks, "
                          "run_template, reopen_task; реестры: create_record {registry, values}, update_record "
                          "{record_id, values}, delete_record {record_id}, mark_paid {record_id}, create_registry "
                          "{name, fields: [{name, kind, values?, registry?}]}, add_field {registry, name, kind, "
                          "values?, target?}), args — его аргументы, label — короткая подпись пункта "
                          "по-русски («Завести 8 почт»). На созданное раньше в том же списке ссылайтесь строкой "
                          "\"$N\" (N — номер пункта с нуля), например task_id=\"$0\". task_id — задача, к которой "
                          "относится предложение (карточка появится в её чате).")
    def propose_changes(title: str, changes: list[dict], task_id: int | None = None) -> dict:
        def f(db, w):
            p = P.create(db, title, changes, task_id, source=w.source)
            return {"proposal_id": p.id, "state": "ждёт «Подтвердить»", "items": len(p.changes)}

        return run("propose_changes", f)

    @mcp.tool(description="Предложения, которые ждут «Подтвердить» (или все: state=null), и что с ними стало.")
    def list_proposals(state: str | None = "pending", task_id: int | None = None) -> list[dict]:
        return run("list_proposals", lambda db, w: [P.as_dict(p) for p in P.listing(db, state, task_id)])

    @mcp.tool(description="Текст дайджеста из данных Task Hub: kind=morning (план дня, переносы) или evening "
                          "(итог дня, что уйдёт в переносы, что завтра). Присылайте его пользователю как есть.")
    def digest(kind: str = "morning") -> dict:
        return run("digest", lambda db, w: D.compose(db, kind))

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
