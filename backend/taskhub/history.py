"""История изменений и откат.

Любое изменение отслеживаемых моделей внутри `action(...)` автоматически пишется в таблицу `change`
(слушатель after_flush). Откат группы возвращает «было» и сам записывается как новое действие.
"""
from __future__ import annotations

import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import date, datetime

from sqlalchemy import Date, DateTime, event, insert, inspect, or_, select
from sqlalchemy.orm import Session, aliased

from .models import TRACKED, Change, ChecklistItem, Comment, Link, Task, utcnow


# Действия пользователя за один запрос: номер последнего уходит в заголовке ответа (security.Guard), и «Отменить» в
# сообщении отменяет именно его, а не то, что тем временем сделали на другом экране.
DID: ContextVar[list | None] = ContextVar("taskhub_did", default=None)


@dataclass
class Action:
    actor: str
    source: str
    summary: str
    tool: str | None = None
    detail: str | None = None
    undo_of: str | None = None
    group_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    count: int = 0


def jsonable(v):
    if isinstance(v, datetime):
        return v.isoformat(timespec="seconds")
    if isinstance(v, date):
        return v.isoformat()
    return v


def row_dict(obj) -> dict:
    return {a.key: jsonable(getattr(obj, a.key)) for a in inspect(obj).mapper.column_attrs}


def _pk(obj) -> str:
    return str(inspect(obj).mapper.primary_key_from_instance(obj)[0])


def _task_id(obj) -> int | None:
    if isinstance(obj, Task):
        return obj.id
    if isinstance(obj, (ChecklistItem, Comment)):
        return obj.task_id
    if isinstance(obj, Link):
        return obj.blocked_id
    return None


@contextmanager
def action(db: Session, actor: str, source: str, summary: str, tool: str | None = None, undo_of: str | None = None,
           detail: str | None = None, group: str | None = None):
    """Группа изменений с подписью. Вложенный вызов работает внутри внешней группы. group — продолжить прежнее действие:
    откат вернёт и его, и это (chains.shift)."""
    outer = db.info.get("action")
    if outer is not None:
        yield outer
        return
    act = Action(actor=actor, source=source, summary=summary, tool=tool, undo_of=undo_of, detail=detail)
    if group:
        act.group_id = group
    db.info["action"] = act
    try:
        yield act
        db.flush()
        did = DID.get()
        if did is not None and act.count and act.actor == "me":
            did.append(act.group_id)
    finally:
        db.info["action"] = None


@event.listens_for(Session, "after_flush")
def _capture(session: Session, _ctx) -> None:
    act: Action | None = session.info.get("action")
    if act is None:
        return
    rows = []

    def add(obj, op, before, after):
        rows.append(
            dict(
                group_id=act.group_id, at=utcnow(), actor=act.actor, source=act.source, summary=act.summary,
                detail=act.detail, tool=act.tool, entity=obj.__tablename__, entity_id=_pk(obj), task_id=_task_id(obj), op=op,
                before=before, after=after, undo_of=act.undo_of,
            )
        )

    for obj in session.new:
        if obj.__tablename__ in TRACKED:
            add(obj, "create", None, row_dict(obj))
    for obj in session.dirty:
        if obj.__tablename__ not in TRACKED or not session.is_modified(obj, include_collections=False):
            continue
        st = inspect(obj)
        before, after = {}, {}
        for a in st.mapper.column_attrs:
            h = st.attrs[a.key].history
            if h.has_changes():
                b = jsonable(h.deleted[0]) if h.deleted else None
                n = jsonable(h.added[0]) if h.added else None
                if b != n:
                    before[a.key], after[a.key] = b, n
        if after:
            add(obj, "update", before, after)
    for obj in session.deleted:
        if obj.__tablename__ in TRACKED:
            add(obj, "delete", row_dict(obj), None)
    if rows:
        act.count += len(rows)
        session.connection().execute(insert(Change.__table__), rows)


# ---------- откат ----------

RANK = {"setting": 0, "task_type": 0, "chain_template": 0, "template_step": 1, "chain": 1, "task": 2,
        "link": 3, "comment": 3, "checklist_item": 3, "registry": 0, "reg_field": 1, "reg_view": 1, "record": 2,
        "goal": 0, "milestone": 1, "goal_value": 2,
        "kb_article": 0, "kb_version": 1, "kb_link": 1, "kb_comment": 1}

FIELD_RU = {"title": "название", "state": "состояние", "day": "дата", "part": "часть дня", "done": "отметка",
            "repeat": "повтор", "missed": "пропуски", "wait_since": "«Жду ответа»", "wait_for": "от кого ответ",
            "text": "текст", "done_note": "«Что сделано»", "assignee": "исполнитель", "hint": "подсказка",
            "data": "значения записи", "name": "название", "kind": "тип поля", "opts": "настройки",
            "target": "цель", "deadline": "срок", "value": "значение", "is_main": "главная", "rules": "правила",
            "source": "откуда значение", "measure": "мера", "links": "привязки", "body": "текст статьи",
            "section": "раздел", "article_id": "статья"}


# JSON-колонки, которые откатываются по ключам, а не целиком. True — о расхождении спросить, False — служебные
# отметки (record.meta), их возвращают молча
MERGED = {"data": True, "meta": False}


def _changed_keys(before: dict, after: dict) -> list[str]:
    return [k for k in {*before, *after} if before.get(k) != after.get(k)]


def _show(v) -> str:
    if isinstance(v, dict):
        return v.get("date") or "…"
    return "пусто" if v in (None, "") else str(v)


def _word(key: str, v):
    if key == "repeat":
        from .repeat import text

        return text(v) if v else "не повторяется"
    return v


class UndoError(Exception):
    pass


class UndoConflict(Exception):
    def __init__(self, conflicts: list[dict]):
        super().__init__("conflict")
        self.conflicts = conflicts


def _from_json(model, key, value):
    col = model.__table__.columns[key]
    if value is None:
        return None
    if isinstance(col.type, DateTime):
        return datetime.fromisoformat(value)
    if isinstance(col.type, Date):
        return date.fromisoformat(value)
    return value


def _pk_value(model, entity_id: str):
    col = list(model.__table__.primary_key.columns)[0]
    return int(entity_id) if col.type.python_type is int else entity_id


_Later = aliased(Change)


def undo_group(db: Session, group_id: str, actor: str = "me", source: str = "web", force: bool = False,
               tool: str | None = None) -> str:
    changes = db.scalars(select(Change).where(Change.group_id == group_id).order_by(Change.id.desc())).all()
    if not changes:
        raise UndoError("Нет такого действия")
    if any(c.undone_by for c in changes):
        raise UndoError("Это действие уже откачено")

    conflicts: list[dict] = []
    deletes, sets, inserts = [], [], {}
    for ch in changes:
        model = TRACKED[ch.entity]
        obj = db.get(model, _pk_value(model, ch.entity_id))
        # откат более позднего действия и само это действие гасят друг друга — это не «меняли с тех пор»
        cancelled = select(_Later.group_id).where(_Later.id > ch.id, _Later.undone_by.is_not(None))
        later = db.scalar(
            select(Change.id).where(
                Change.entity == ch.entity, Change.entity_id == ch.entity_id, Change.id > ch.id,
                Change.group_id != group_id, Change.undone_by.is_(None),
                or_(Change.undo_of.is_(None), Change.undo_of.not_in(cancelled)),
            ).limit(1)
        )
        if ch.op == "create":
            if obj is None:
                continue
            if later:
                conflicts.append({"entity": ch.entity, "id": ch.entity_id, "field": None,
                                  "message": "запись с тех пор меняли — откат удалит её вместе с изменениями"})
            deletes.append(obj)
        elif ch.op == "update":
            if obj is None:
                conflicts.append({"entity": ch.entity, "id": ch.entity_id, "field": None, "message": "запись уже удалена"})
                continue
            for k, v_after in (ch.after or {}).items():
                cur = jsonable(getattr(obj, k))
                if k in MERGED and isinstance(cur, dict) and isinstance(v_after, dict):
                    # значения записи: сверяются и возвращаются только поля, которые меняло это действие
                    b4 = (ch.before or {}).get(k) or {}
                    for f in _changed_keys(b4, v_after):
                        if MERGED[k] and cur.get(f) != v_after.get(f):
                            conflicts.append({"entity": ch.entity, "id": ch.entity_id, "field": f"{k}.{f}",
                                              "current": cur.get(f), "restore": b4.get(f),
                                              "message": f"значение с тех пор изменили: «{_show(cur.get(f))}» будет "
                                                         f"заменено на «{_show(b4.get(f))}»"})
                    continue
                if cur != v_after:
                    conflicts.append({"entity": ch.entity, "id": ch.entity_id, "field": k, "current": cur,
                                      "restore": ch.before.get(k),
                                      "message": f"{FIELD_RU.get(k, k)} с тех пор изменили: «{_word(k, cur)}» будет "
                                                 f"заменено на «{_word(k, ch.before.get(k))}»"})
            sets.append((obj, model, ch.before or {}, ch.after or {}))
        elif ch.op == "delete":
            if obj is not None:
                continue
            # по одному разу: до 1.9.5 удаление шаблона записывало его шаги дважды
            inserts[ch.entity, ch.entity_id] = (model, ch.before or {})

    if conflicts and not force:
        raise UndoConflict(conflicts)

    first = changes[-1]
    with action(db, actor, source, f"Откат: {first.summary}", tool=tool, undo_of=group_id) as act:
        for model, data in sorted(inserts.values(), key=lambda x: (RANK.get(x[0].__tablename__, 9), x[1].get("parent_id") is not None)):
            db.add(model(**{k: _from_json(model, k, v) for k, v in data.items()}))
            db.flush()
        for obj, model, before, after in sets:
            for k, v in before.items():
                if k in MERGED and isinstance(v, dict) and isinstance(after.get(k), dict):
                    merged = dict(getattr(obj, k) or {})
                    for f in _changed_keys(v, after[k]):
                        if f in v:
                            merged[f] = v[f]
                        else:
                            merged.pop(f, None)
                    setattr(obj, k, merged)
                    continue
                setattr(obj, k, _from_json(model, k, v))
        db.flush()
        for obj in sorted(deletes, key=lambda o: -RANK.get(o.__tablename__, 9)):
            db.delete(obj)
            db.flush()
        for ch in changes:
            ch.undone_by = act.group_id
    return act.group_id
