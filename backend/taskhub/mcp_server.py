"""MCP-сервер для Гермеса. Инструменты вызывают те же сервисы, что и веб, от имени actor=hermes, поэтому каждое
действие Гермеса попадает в журнал и откатывается. source — откуда попросили (chat, telegram, schedule) по событиям
плагина; не видно откуда — mcp."""
from __future__ import annotations

import hmac
import json
import logging
import time
from datetime import datetime, timedelta, timezone

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.streamable_http_manager import StreamableHTTPASGIApp
from mcp.server.transport_security import TransportSecuritySettings
from sqlalchemy import distinct, func, select
from starlette.routing import Route

from . import digest as D
from . import ops as O
from . import proposals as P
from . import services as S
from .history import UndoConflict, UndoError, undo_group
from . import registries as R
from .models import CARRY, Chain, ChainTemplate, Change, Record, Registry, TaskType

# в журнал сервиса — только имя вызванного инструмента, без аргументов: видно, чем Гермес пользовался
log = logging.getLogger("taskhub.mcp")

INSTRUCTIONS = """Task Hub — личная система задач пользователя (конвейер: прокси → аккаунты → регистрация → прогрев →
постинг). Даты — ГГГГ-ММ-ДД, части дня: morning (утро), day (день), evening (вечер). Всё, что вы меняете, пишется
в журнал с пометкой «Гермес» и может быть откачено пользователем. Удалять нельзя — только в беклог или архив.
Много изменений сразу (больше лимита из get_settings: hermes_bulk_limit), разбиение задачи на шаги и архив —
не делайте сами, а соберите в одно предложение propose_changes: пользователь увидит карточку и нажмёт
«Подтвердить» — тогда всё применится одной группой. Пункты чек-листа с assignee=hermes пользователь отдал вам:
сделайте, что можете, отметьте и запишите «Что сделано». Отвечайте по-русски.

Повторяющееся дело («каждый понедельник отчёт») — одна задача с repeat: следующий раз Task Hub создаёт сам после
«Готово», не заводите разы вперёд. Пользователь написал кому-то и ждёт — wait_answer, а не перенос на другой день.

Свои реестры (Аккаунты, Прокси, Оплаты и другие) — таблицы пользователя: list_registries, find_records,
get_record. Одну запись можно изменить самому (create_record, update_record, mark_paid) — пользователь откатит
из журнала. Больше одной записи за раз, удаление записей, новый реестр или поле — только через propose_changes
(действия create_record, update_record, delete_record, mark_paid, create_registry, add_field). Пользователь
сказал «оплатил VPS» — найдите запись в реестре с оплатами и вызовите mark_paid: дата сдвинется на следующий
период. Паролей, кодов и cookie в реестрах нет и не должно быть — не записывайте их.

Шаблоны цепочек и типы задач (list_templates, list_types): новые — только через propose_changes (create_type —
подсказка и чек-лист для повторяющейся задачи, create_template — шаги по порядку). День шага считается от запуска,
первый — 0; {N} в названиях — число, которое спросят при запуске. Подходящий тип уже есть — берите его.

Цели пользователя (list_goals, get_goal): накопить к сроку, держать темп за период, держать уровень или результат
по вехам (не число, а итог: «английский до B1»; прогресс — доля отмеченных вех). «Успеваем / отстаём» считает Task
Hub — берите его слова, не пересчитывайте. Пользователь назвал значение («за декабрь 18 постов», «пришло 80 тысяч»)
— set_goal_value (add=true, если это прибавка к накопленному). Пользователь сказал, что прошёл веху («сдал тест
A2») — найдите её в get_goal и отметьте set_milestone_done. У цели по реестру значение считается само — не вносите.
Цель, которая на деле одно действие («сварить кофе»), предложите завести задачей. Новая цель, вехи, их даты и привязки — только через propose_changes с goal_id
(create_goal, update_goal, create_milestone, update_milestone, delete_milestone); у вехи заполняйте why — какое
правило дало дату. Собирая день, ставьте выше задачи с отметкой goal (ведут к вехе), прежде всего главной цели.

Справочник пользователя — инструкции и экспресс-справка (search_articles, get_article). У задачи в get_task есть
articles: прежде чем помогать с задачей или отвечать «как это делается», прочитайте её статьи и опирайтесь на их
текст. Увидели по выполненным задачам, что в статье устарел шаг, — propose_article_edit с точными заменами
{find, replace} и why (на каких задачах и цифрах это видно): по настройке пользователя правка ждёт «Подтвердить»
или сохраняется версией сразу. Новая статья или привязка статьи — только через propose_changes (create_article,
link_article). Полезный совет из задачи — comment_article с task_id."""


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


# «один заход»: окно, в котором считаются прямые изменения Гермеса. Идёт его дело (видно по событиям плагина) — с его
# начала, но не дальше часа назад; событий нет — последние 15 минут.
RUN_WINDOW, RUN_MAX = timedelta(minutes=15), timedelta(hours=1)


def run_started(activity) -> datetime:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    since = now - RUN_WINDOW
    if activity is not None:
        live = [j.started for j in activity.snapshot() if j.state not in ("done", "error")]
        if live:
            since = datetime.fromtimestamp(min(live) - 1, timezone.utc).replace(tzinfo=None)
    return max(since, now - RUN_MAX)


# Своё действие Гермеса — сделанное через MCP. source у него любой, кроме web: web — то, что применил пользователь по
# «Подтвердить». Имя инструмента MCP — без точки (create_task), у действий сервисов и демо-данных — с точкой (tasks.create).
def is_own(c: Change) -> bool:
    return c.actor == "hermes" and c.source != "web" and "." not in (c.tool or ".")


def hermes_writes(db, since: datetime) -> int:
    """Сколько своих действий (групп журнала) Гермес сделал с этого момента; откаты не считаются."""
    return db.scalar(select(func.count(distinct(Change.group_id))).where(
        Change.actor == "hermes", Change.source != "web", Change.tool.not_like("%.%"), Change.at >= since,
        Change.undo_of.is_(None))) or 0


def build_mcp(SM, cfg, activity=lambda: None):
    mcp = MCPServer(name="taskhub", instructions=INSTRUCTIONS, log_level="WARNING")

    def origin(tool: str) -> str:
        act = activity()
        return act.origin(tool) if act is not None else "mcp"

    def run(tool: str, fn, write: bool = False):
        log.info("MCP-инструмент %s", tool)
        who = S.Who("hermes", origin(tool), tool)
        with SM() as db:
            try:
                if write is True or (callable(write) and write(db)):
                    limit = S.get_settings(db)["hermes_bulk_limit"]
                    if hermes_writes(db, run_started(activity())) >= limit:
                        raise ToolError(f"Лимит пользователя — {limit} изменений за один заход без подтверждения, он "
                                        "исчерпан. Остальное соберите одним propose_changes: пользователь нажмёт "
                                        "«Подтвердить».")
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
                          "по умолчанию сегодня в часовом поясе пользователя. hours — часы: avail — сколько есть, planned — "
                          "сколько запланировано, unrated — задач без оценки (всё в минутах), hint — что не помещается. "
                          "Собираешь день — не планируй больше, чем есть времени.")
    def day_plan(day: str | None = None) -> dict:
        def f(db, w):
            from . import goals as G
            from . import hours as H

            out = S.day_plan(db, S._day(day))
            out["hours"] = H.view(db, out)
            G.mark_items(db, out["items"])
            out["main_goal"] = G.strip(db)
            return out

        return run("day_plan", f)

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
                          "чек-лист и оценку типа. «Напомни в 15:30» — задача с day и time: перед началом Task Hub "
                          "сам напишет в Telegram (за сколько минут — remind_min в настройках). repeat — повтор, как в "
                          "set_repeat: «каждый понедельник отчёт» — одна задача с repeat, а не много задач.")
    def create_task(title: str = "", day: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, type_id: int | None = None, kind: str = "task",
                    tag: str | None = None, until_day: str | None = None, repeat: dict | None = None) -> dict:
        return run("create_task", lambda db, w: O.create_task(db, w, title, day, part, time, estimate_min, type_id,
                                                              kind, tag, until_day, repeat), write=True)

    @mcp.tool(description="Повтор задачи. repeat = {every: day | week | month | year, n?: раз в сколько (1), days?: дни "
                          "недели [1..7], 1 — понедельник, base?: plan (по календарю, обычно) | done (отсчёт от дня, когда "
                          "сделали: «раз в 30 дней менять прокси»)}. {every: none} — больше не повторять. Следующий раз "
                          "появляется сам после «Готово».")
    def set_repeat(task_id: int, repeat: dict) -> dict:
        return run("set_repeat", lambda db, w: O.set_repeat(db, w, task_id, repeat), write=True)

    @mcp.tool(description="Пропустить этот раз у задачи с повтором: она встанет на следующий.")
    def skip_repeat(task_id: int) -> dict:
        return run("skip_repeat", lambda db, w: O.skip_repeat(db, w, task_id), write=True)

    @mcp.tool(description="«Жду ответа»: пользователь написал или позвонил и ждёт. До дня until задачи нет в плане и "
                          "переносах, в этот день она сама вернётся в «Мой день». who — от кого ждёт. Не сказал, до "
                          "какого дня, — через 3 дня.")
    def wait_answer(task_id: int, until: str, who: str = "") -> dict:
        return run("wait_answer", lambda db, w: O.wait_answer(db, w, task_id, until, who), write=True)

    @mcp.tool(description="Ответ пришёл: задача из «Жду ответа» снова в плане на сегодня.")
    def answer_received(task_id: int) -> dict:
        return run("answer_received", lambda db, w: O.answer_received(db, w, task_id), write=True)

    @mcp.tool(description="Изменить поля задачи: title, part, time, estimate_min, tag, hint, day, until_day, type_id.")
    def update_task(task_id: int, title: str | None = None, part: str | None = None, time: str | None = None,
                    estimate_min: int | None = None, tag: str | None = None, hint: str | None = None,
                    day: str | None = None, until_day: str | None = None, type_id: int | None = None) -> dict:
        return run("update_task", lambda db, w: O.update_task(db, w, task_id, title, part, time, estimate_min, tag, hint,
                                                              day, until_day, type_id), write=True)

    @mcp.tool(description="Отметить задачу готовой. Если она ждёт другую по жёсткой связи — откажет. В ответе — "
                          "задачи, которые перестали ждать.")
    def complete_task(task_id: int) -> dict:
        return run("complete_task", lambda db, w: O.complete_task(db, w, task_id), write=True)

    @mcp.tool(description="Вернуть выполненную задачу в работу.")
    def reopen_task(task_id: int) -> dict:
        return run("reopen_task", lambda db, w: O.reopen_task(db, w, task_id), write=True)

    @mcp.tool(description="Запланировать задачу на дату (и часть дня). Так же разбираются переносы.")
    def plan_task(task_id: int, day: str, part: str | None = None, time: str | None = None) -> dict:
        return run("plan_task", lambda db, w: O.plan_task(db, w, task_id, day, part, time), write=True)

    @mcp.tool(description="Сдвинуть цепочку: незакрытые шаги переезжают на days дней (можно меньше нуля) или так, чтобы первый "
                          "из них встал на день to; промежутки сохраняются, сделанные шаги стоят. from_task — с какого шага, без "
                          "него — с первого незакрытого. Перенесли один шаг цепочки — спросите, сдвинуть ли остальные. "
                          "late_milestones — вехи, к которым цепочка теперь не успевает: скажите о них.")
    def shift_chain(chain_id: int, days: int | None = None, to: str | None = None, from_task: int | None = None) -> dict:
        return run("shift_chain", lambda db, w: O.shift_chain(db, w, chain_id, days, to, from_task), write=True)

    @mcp.tool(description="Вернуть задачу в беклог (без даты).")
    def move_to_backlog(task_id: int) -> dict:
        return run("move_to_backlog", lambda db, w: O.move_to_backlog(db, w, task_id), write=True)

    def ask_first(db, w, task_id: int, change: dict, label: str) -> dict | None:
        """Настройка «Удаление и архив — спрашивать»: вместо архива — предложение на «Подтвердить»."""
        if S.get_settings(db)["hermes_delete"] != "ask":
            return None
        S.get_task(db, task_id)
        p = P.create(db, label, [{**change, "label": label}], task_id, source=w.source)
        return {"proposal_id": p.id, "state": "ждёт «Подтвердить»",
                "note": "Архив — только с согласия пользователя: в чате задачи появилась карточка «Подтвердить»."}

    @mcp.tool(description="Убрать задачу в архив. Если пользователь велел спрашивать про удаление и архив, вместо "
                          "архива появится карточка «Подтвердить».")
    def archive_task(task_id: int) -> dict:
        def f(db, w):
            return (ask_first(db, w, task_id, {"tool": "archive_task", "args": {"task_id": task_id}}, "Убрать в архив")
                    or O.archive_task(db, w, task_id))

        return run("archive_task", f, write=True)

    @mcp.tool(description="Разобрать перенос: action = today | tomorrow | date (нужен day) | backlog | archive. "
                          "archive при «спрашивать про архив» станет карточкой «Подтвердить».")
    def resolve_carry(task_id: int, action: str, day: str | None = None) -> dict:
        def f(db, w):
            if action == "archive":
                pending = ask_first(db, w, task_id, {"tool": "resolve_carry", "args": {"task_id": task_id,
                                                                                         "action": "archive"}},
                                    "Убрать перенос в архив")
                if pending:
                    return pending
            return O.resolve_carry(db, w, task_id, action, day)

        return run("resolve_carry", f, write=True)

    @mcp.tool(description="Добавить пункт чек-листа. parent_id — сделать подпунктом (один уровень).")
    def add_checklist_item(task_id: int, text: str, parent_id: int | None = None, estimate_min: int | None = None) -> dict:
        return run("add_checklist_item", lambda db, w: O.add_checklist_item(db, w, task_id, text, parent_id, estimate_min), write=True)

    @mcp.tool(description="Отметить пункт чек-листа (done=false — снять отметку).")
    def check_item(item_id: int, done: bool = True) -> dict:
        return run("check_item", lambda db, w: O.check_item(db, w, item_id, done), write=True)

    @mcp.tool(description="Записать «Что сделано» к пункту чек-листа.")
    def add_done_note(item_id: int, text: str) -> dict:
        return run("add_done_note", lambda db, w: O.add_done_note(db, w, item_id, text), write=True)

    @mcp.tool(description="Комментарий к задаче от Гермеса.")
    def add_comment(task_id: int, text: str) -> dict:
        return run("add_comment", lambda db, w: O.add_comment(db, w, task_id, text), write=True)

    @mcp.tool(description="Связать задачи: blocker блокирует blocked. hard=false — мягкая связь (можно раньше, "
                          "с предупреждением).")
    def link_tasks(blocker_id: int, blocked_id: int, hard: bool = True) -> dict:
        return run("link_tasks", lambda db, w: O.link_tasks(db, w, blocker_id, blocked_id, hard), write=True)

    @mcp.tool(description="Запустить шаблон цепочки на дату: создаст цепочку name и задачу на каждый шаг со связями. "
                          "n подставится вместо {N} (например, число аккаунтов).")
    def run_template(template_id: int, start: str, name: str, n: int | None = None) -> dict:
        return run("run_template", lambda db, w: O.run_template(db, w, template_id, start, name, n), write=True)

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
        return run("create_record", lambda db, w: O.create_record(db, w, registry, values), write=True)

    @mcp.tool(description="Изменить ОДНУ запись: values — {название поля: новое значение}, пустая строка очищает. "
                          "Несколько записей — через propose_changes.")
    def update_record(record_id: int, values: dict) -> dict:
        return run("update_record", lambda db, w: O.update_record(db, w, record_id, values), write=True)

    @mcp.tool(description="«Оплачено» у записи с датой оплаты: дата сдвигается на следующий период (месяц, год…), "
                          "задача «Оплатить …» закрывается. Пользователь сможет откатить.")
    def mark_paid(record_id: int) -> dict:
        return run("mark_paid", lambda db, w: O.mark_paid(db, w, record_id), write=True)

    # ---------- цели ----------

    @mcp.tool(description="Цели пользователя: значение, «успеваем / отстаём» (считает Task Hub), ближайшая веха, "
                          "строка для дайджеста. Главная цель — is_main.")
    def list_goals() -> dict:
        def f(db, w):
            from . import goals as G

            res = G.listing(db)
            keep = ("id", "name", "kind_text", "is_main", "value_text", "of_text", "label", "signal", "next_milestone",
                    "digest", "unit", "target", "deadline", "period")
            return {"goals": [{k: g.get(k) for k in keep} for g in res["goals"]],
                    "archive": [{"id": a["id"], "name": a["name"], "state": a["state"]} for a in res["archive"]]}

        return run("list_goals", f)

    @mcp.tool(description="Цель целиком: вид, срок, откуда значение, правила расчёта, вехи с мерой, датами, «Откуда "
                          "даты» и привязанными цепочками, столбики темпа, внесённые значения, ждущие предложения.")
    def get_goal(goal_id: int) -> dict:
        def f(db, w):
            from . import goals as G

            g = G.get_goal(db, goal_id)
            e = G.evaluate(db, g)
            e["values"] = G.values_history(db, g.id, 12)
            return e

        return run("get_goal", f)

    @mcp.tool(description="Внести значение цели или вехи с ручной мерой. value — число; add=true — прибавить к "
                          "текущему (для «пришло ещё 80 тысяч»). У темпа значение — за период, в который попадает day "
                          "(по умолчанию сегодня). Пользователь сможет откатить.")
    def set_goal_value(goal_id: int, value: float, day: str | None = None, milestone_id: int | None = None,
                       add: bool = False) -> dict:
        return run("set_goal_value", lambda db, w: O.set_goal_value(db, w, goal_id, value, day, milestone_id, add), write=True)

    @mcp.tool(description="Отметить веху цели пройденной (done=false — снять отметку): «сдал тест A2», «прошёл курс». "
                          "milestone_id — из get_goal. У цели «результат по вехам» это и есть прогресс. Пользователь "
                          "сможет откатить.")
    def set_milestone_done(milestone_id: int, done: bool = True) -> dict:
        return run("set_milestone_done", lambda db, w: O.set_milestone_done(db, w, milestone_id, done), write=True)

    # ---------- справочник ----------

    @mcp.tool(description="Найти статьи справочника по словам в названии и тексте (без учёта регистра). kind: guide "
                          "(инструкция) | quick (экспресс-справка). В ответе — кусок текста с совпадением.")
    def search_articles(q: str, kind: str | None = None) -> dict:
        def f(db, w):
            from . import kb as K

            res = K.search(db, q, kind)
            return {"found": len(res), "articles": [{"id": a["id"], "title": a["title"], "kind": a["kind_ru"],
                                                     "section": a["section"], "version": a["version"],
                                                     "snippet": "".join((a["snippet"] or {}).values()) if a["snippet"] else ""}
                                                    for a in res]}

        return run("search_articles", f)

    @mcp.tool(description="Статья справочника целиком: Markdown текущей версии, вид, раздел, где используется, "
                          "история версий, комментарии и правки, которые ждут «Подтвердить». article — номер или "
                          "точное название.")
    def get_article(article: str) -> dict:
        def f(db, w):
            from . import kb as K

            d = K.full(db, K.find_article(db, article))
            return {k: d[k] for k in ("id", "title", "kind_ru", "section", "version", "body", "used_in", "versions",
                                      "comments")} | {"pending_edits": [{"id": p["id"], "title": p["title"]}
                                                                         for p in d["proposals"]]}

        return run("get_article", f)

    @mcp.tool(description="Правка статьи справочника. edits — список замен [{find, replace}]: find — точный кусок "
                          "текущего текста (из get_article), replace — новый; или body — новый текст целиком. why — "
                          "почему (на каких задачах и цифрах это видно), note — короткая подпись версии. Режим "
                          "пользователя propose — правка ждёт «Подтвердить» на статье; allow — сохраняется версией "
                          "«Гермес» сразу (откатывается из журнала).")
    def propose_article_edit(article_id: int, why: str, edits: list[dict] | None = None, body: str | None = None,
                             title: str | None = None, note: str = "", task_id: int | None = None) -> dict:
        def f(db, w):
            from . import kb as K

            return K.propose_edit(db, w, article_id, why, edits, body, title, note, task_id)

        return run("propose_article_edit", f, write=lambda db: S.get_settings(db)["hermes_kb"] == "allow")

    @mcp.tool(description="Комментарий к статье справочника от Гермеса (совет, наблюдение). task_id — из какой "
                          "задачи совет.")
    def comment_article(article_id: int, text: str, task_id: int | None = None) -> dict:
        return run("comment_article", lambda db, w: O.comment_article(db, w, article_id, text, task_id), write=True)

    # ---------- «Подтвердить» и дайджест ----------

    @mcp.tool(description="Предложить изменения на «Подтвердить»: ничего не меняет, пока пользователь не нажмёт "
                          "кнопку. changes — список {tool, args, label}: tool — одно из изменяющих действий Task Hub "
                          "(create_task, update_task, complete_task, plan_task, move_to_backlog, archive_task, "
                          "set_repeat, skip_repeat, wait_answer, answer_received, "
                          "resolve_carry, add_checklist_item, check_item, add_done_note, add_comment, link_tasks, "
                          "run_template, shift_chain, reopen_task; шаблоны: create_type {name, default_title?, hint?, checklist?: "
                          "[{text, estimate_min?, hermes_can?}], estimate_min?, part?}, create_template {name, "
                          "description?, steps: [{title, type? (название или id), day (от запуска, первый 0), days?, "
                          "part?, short?, wait? (false — можно начать раньше прошлого)}]}; "
                          "реестры: create_record {registry, values}, update_record "
                          "{record_id, values}, delete_record {record_id}, mark_paid {record_id}, create_registry "
                          "{name, fields: [{name, kind, values?, registry?}]}, add_field {registry, name, kind, "
                          "values?, target?}; цели: create_goal {name, kind: accum|rate|level|result, target, unit, direction: ge|le, "
                          "deadline?, start_value?, period: day|week|month?, since?, source?, rules?, milestones?: "
                          "[{name, day}] — у result вместо target}, update_goal "
                          "{goal_id, …}, set_goal_value {goal_id, value, add?}, create_milestone {goal_id, name, day, "
                          "note?, why, measure? {target, direction, source}, links? [{type: chain|task|template, id}]}, "
                          "update_milestone {milestone_id, …}, delete_milestone {milestone_id}; справочник: create_article {title, "
                          "kind: guide|quick, section, body}, update_article {article_id, edits [{find, replace}] | body, "
                          "why}, link_article {article_id, target: task|registry|type|step, target_id}, comment_article "
                          "{article_id, text, task_id?}), args — его аргументы, label — короткая подпись пункта "
                          "по-русски («Завести 8 почт»). На созданное раньше в том же списке ссылайтесь строкой "
                          "\"$N\" (N — номер пункта с нуля), например task_id=\"$0\". task_id — задача, к которой "
                          "относится предложение (карточка появится в её чате); goal_id — цель (карточка на странице цели).")
    def propose_changes(title: str, changes: list[dict], task_id: int | None = None, goal_id: int | None = None) -> dict:
        def f(db, w):
            p = P.create(db, title, changes, task_id, source=w.source, goal_id=goal_id)
            return {"proposal_id": p.id, "state": "ждёт «Подтвердить»", "items": len(p.changes)}

        return run("propose_changes", f)

    @mcp.tool(description="Предложения, которые ждут «Подтвердить» (или все: state=null), и что с ними стало.")
    def list_proposals(state: str | None = "pending", task_id: int | None = None) -> list[dict]:
        return run("list_proposals", lambda db, w: [P.as_dict(p) for p in P.listing(db, state, task_id)])

    @mcp.tool(description="Текст дайджеста из данных Task Hub: kind=morning (план дня, переносы) или evening "
                          "(итог дня, что уйдёт в переносы, что завтра). Присылайте его пользователю как есть.")
    def digest(kind: str = "morning") -> dict:
        return run("digest", lambda db, w: D.compose(db, kind))

    @mcp.tool(description="Откатить СВОЁ действие из журнала по group_id (сделанное вами через Task Hub, не "
                          "пользователем и не по «Подтвердить»). Если поле с тех пор меняли — вернёт список конфликтов: "
                          "тогда скажите пользователю, он откатит сам в «Журнале». force не действует.")
    def undo(group_id: str, force: bool = False) -> dict:
        with SM() as db:
            rows = db.scalars(select(Change).where(Change.group_id == group_id)).all()
            if not rows:
                raise ToolError("Нет такого действия")
            if not all(is_own(c) for c in rows):
                raise ToolError("Откатить можно только своё действие. Это сделал пользователь (или оно применено по "
                                "«Подтвердить») — откатить его может только он, в «Журнале».")
            try:
                g = undo_group(db, group_id, "hermes", origin("undo"), False, tool="undo")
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
            allowed_origins=["http://127.0.0.1:*", "http://localhost:*", *([cfg.public_url] if cfg.public_url else [])],
        ),
    )
    asgi = TokenGate(StreamableHTTPASGIApp(mcp.session_manager), cfg.mcp_token)
    route = Route("/mcp", endpoint=asgi, methods=["GET", "POST", "DELETE"])
    return route, mcp
