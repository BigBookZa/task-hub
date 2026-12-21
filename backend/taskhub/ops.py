"""Изменяющие действия Гермеса — одно место для MCP-инструментов и для «Подтвердить».

OPS[name](db, who, **args) -> dict. MCP-инструмент вызывает действие сразу; предложение (propose_changes) хранит
список {tool, args, label} и применяет его целиком после «Подтвердить» — одной группой журнала.
"""
from __future__ import annotations

from datetime import timedelta
from typing import Callable

from . import services as S
from .models import CARRY


def brief(db, t):
    return S.task_brief(db, t, S._waiting_map(db, [t.id]).get(t.id))


def create_task(db, w, title: str = "", day=None, part=None, time=None, estimate_min=None, type_id=None,
                kind: str = "task", tag=None, until_day=None) -> dict:
    return brief(db, S.create_task(db, w, title, kind, day, until_day, part, time, estimate_min, type_id, tag))


def update_task(db, w, task_id: int, title=None, part=None, time=None, estimate_min=None, tag=None, hint=None,
                day=None, until_day=None, type_id=None) -> dict:
    fields = {k: v for k, v in dict(title=title, part=part, time=time, estimate_min=estimate_min, tag=tag, hint=hint,
                                    day=day, until_day=until_day, type_id=type_id).items() if v is not None}
    if not fields:
        raise S.ServiceError("Нечего менять")
    return brief(db, S.update_task(db, w, task_id, **fields))


def complete_task(db, w, task_id: int) -> dict:
    t, freed = S.complete_task(db, w, task_id)
    return {"task": brief(db, t), "freed": [{"id": x.id, "title": x.title} for x in freed]}


def reopen_task(db, w, task_id: int) -> dict:
    return brief(db, S.reopen_task(db, w, task_id))


def plan_task(db, w, task_id: int, day, part=None, time=None) -> dict:
    return brief(db, S.plan_task(db, w, task_id, day, part, time))


def move_to_backlog(db, w, task_id: int) -> dict:
    return brief(db, S.move_to_backlog(db, w, task_id))


def archive_task(db, w, task_id: int) -> dict:
    return brief(db, S.archive_task(db, w, task_id))


def resolve_carry(db, w, task_id: int, action: str, day=None) -> dict:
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


def add_checklist_item(db, w, task_id: int, text: str, parent_id=None, estimate_min=None) -> dict:
    it = S.add_item(db, w, task_id, text, parent_id, estimate_min)
    return {"id": it.id, "text": it.text, "parent_id": it.parent_id}


def check_item(db, w, item_id: int, done: bool = True) -> dict:
    it = S.check_item(db, w, item_id, done)
    return {"id": it.id, "done": it.done}


def add_done_note(db, w, item_id: int, text: str) -> dict:
    it = S.update_item(db, w, item_id, done_note=text)
    return {"id": it.id, "done_note": it.done_note}


def add_comment(db, w, task_id: int, text: str) -> dict:
    c = S.add_comment(db, w, task_id, text)
    return {"id": c.id}


def link_tasks(db, w, blocker_id: int, blocked_id: int, hard: bool = True) -> dict:
    l = S.link_tasks(db, w, blocker_id, blocked_id, hard)
    return {"id": l.id}


def run_template(db, w, template_id: int, start, name: str, n=None) -> dict:
    ch = S.run_template(db, w, template_id, start, name, n)
    db.flush()
    db.refresh(ch)
    return S.chain_dict(db, ch)


OPS: dict[str, Callable[..., dict]] = {f.__name__: f for f in (
    create_task, update_task, complete_task, reopen_task, plan_task, move_to_backlog, archive_task, resolve_carry,
    add_checklist_item, check_item, add_done_note, add_comment, link_tasks, run_template,
)}
