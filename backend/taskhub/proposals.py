"""«Подтвердить»: предложения Гермеса (propose_changes).

Гермес присылает заголовок и список действий {tool, args, label}. Task Hub хранит их и ничего не меняет, пока
пользователь не нажмёт «Подтвердить». Тогда все действия применяются одной группой журнала — одно «Откатить» вернёт
всё. Ошибка в любом действии откатывает всё предложение, оно остаётся ждать с текстом ошибки.
Ссылка на результат раньшего действия того же предложения: строка "$N" в args (N — номер действия с нуля) — id
созданного (например, задача, потом пункты в неё).
"""
from __future__ import annotations

import re
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import ops as O
from . import services as S
from .history import action
from .models import Proposal, utcnow
from .ops import OPS

MAX_CHANGES = 50
REF = re.compile(r"^\$(\d+)$")
# что можно поправить в «Изменить» — текстовые поля действия
EDITABLE_ARGS = ("text", "title", "name")


def _label(tool: str, args: dict) -> str:
    """Подпись действия, если Гермес её не дал."""
    if tool in ("create_milestone", "update_milestone"):
        head = str(args.get("name") or "").strip() or ("Веха" if tool == "create_milestone" else "Изменить веху")
        try:
            day = date.fromisoformat(str(args.get("day"))).strftime("%d.%m.%Y") if args.get("day") else ""
        except ValueError:
            day = str(args.get("day"))
        return S._title(f"{head} — {day}" if day else head)[:200]
    for k in ("text", "title", "name"):
        if isinstance(args.get(k), str) and args[k].strip():
            return S._title(args[k])[:200]
    return {"complete_task": "Отметить задачу готовой", "plan_task": f"Запланировать на {args.get('day', '')}".strip(),
            "set_repeat": "Настроить повтор", "skip_repeat": "Пропустить этот раз",
            "wait_answer": f"Жду ответа до {args.get('until', '')}".strip(), "answer_received": "Ответ получен",
            "move_to_backlog": "Вернуть в беклог", "archive_task": "Убрать в архив", "check_item": "Отметить пункт",
            "link_tasks": "Связать задачи", "shift_chain": "Сдвинуть цепочку", "resolve_carry": "Разобрать перенос", "create_record": "Добавить запись",
            "update_record": "Изменить запись", "delete_record": "Удалить запись", "mark_paid": "Оплачено",
            "add_field": "Добавить поле", "delete_milestone": "Удалить веху", "update_goal": "Изменить цель",
            "update_article": "Правка статьи", "link_article": "Привязать статью",
            "set_goal_value": f"Записать значение цели: {args.get('value', '')}".strip()}.get(tool, tool)


def validate(changes) -> list[dict]:
    if not isinstance(changes, list) or not changes:
        raise S.ServiceError("Предложению нужен хотя бы один пункт")
    if len(changes) > MAX_CHANGES:
        raise S.ServiceError(f"Не больше {MAX_CHANGES} пунктов в одном предложении")
    out = []
    for i, c in enumerate(changes):
        if not isinstance(c, dict):
            raise S.ServiceError(f"Пункт {i}: ждали объект {{tool, args, label}}")
        tool = str(c.get("tool") or "")
        tool = tool.split("__")[-1].removeprefix("mcp_taskhub_")
        if tool not in OPS:
            raise S.ServiceError(f"Пункт {i}: нет такого действия {tool!r}. Можно: {', '.join(sorted(OPS))}")
        args = c.get("args") or {}
        if not isinstance(args, dict):
            raise S.ServiceError(f"Пункт {i}: args — объект")
        for k, v in args.items():
            m = REF.match(v) if isinstance(v, str) else None
            if m and int(m.group(1)) >= i:
                raise S.ServiceError(f"Пункт {i}: {k}={v} ссылается не на раньший пункт")
        label = str(c.get("label") or "").strip()[:200] or _label(tool, args)
        out.append({"tool": tool, "args": args, "label": label})
    return out


PART_RU = {"morning": "утро", "day": "день", "evening": "вечер"}


def _new_type(c: dict) -> None:
    args = c["args"]
    c["label"] = S._title(str(args.get("name") or ""))[:200]
    S._part(args.get("part"))
    O._whole(args.get("estimate_min"), "estimate_min", 1, None)
    items = "; ".join(x["text"] for x in O.type_items(args.get("checklist")))
    rows = [("Подсказка: ", str(args.get("hint") or "").strip()), ("Чек-лист: ", items)]
    c["inside"] = "\n".join(["Тип задачи", *(t + v for t, v in rows if v)])


def _new_template(db: Session, i: int, items: list[dict], own: dict[str, str]) -> None:
    c = items[i]
    args = c["args"]
    c["label"] = S._title(str(args.get("name") or ""))[:200]
    steps, rows = [], ["Шаблон цепочки"]
    for k, (raw, s) in enumerate(zip(args.get("steps") or [None], O.template_steps(args.get("steps"))), 1):
        key = own.get(str(s["type"] or "").strip().lower(), s["type"])
        m = REF.match(key) if isinstance(key, str) else None
        if m:
            src = items[int(m.group(1))] if int(m.group(1)) < i else None
            if src is None or src["tool"] != "create_type":
                raise S.ServiceError(f"Шаг {k}: type={key} — не раньший пункт create_type")
            name, part = src["args"].get("default_title") or src["args"]["name"], src["args"].get("part")
        else:
            t = O.find_type(db, key)
            key, name, part = (t.id, t.default_title or t.name, t.part) if t else (None, "", None)
        steps.append({**(raw if isinstance(raw, dict) else {"title": raw}), "type": key})
        first, last = s["day_offset"], s["day_offset"] + s["duration_days"] - 1
        when = f"день {first}" + (f"–{last}" if last > first else "")
        rows.append(f"{k}. {s['title'] or name} — " + ", ".join(x for x in (when, PART_RU.get(s["part"] or part or "")) if x))
    c["args"], c["inside"] = {**args, "steps": steps}, "\n".join(rows)


def _look_inside(db: Session, items: list[dict]) -> None:
    """Новый тип и новый шаблон. Ошибку в шагах Гермес видит сразу, а не пользователь после «Подтвердить». Что внутри,
    в подпись пункта не помещается, а подтверждают именно это — отдельным текстом. Тип шага запоминается по id, а
    тип из этого же предложения — ссылкой «$N»: его название можно поправить в «Изменить»."""
    own: dict[str, str] = {}
    for i, c in enumerate(items):
        if c["tool"] == "create_type":
            _new_type(c)
            own[c["label"].lower()] = f"${i}"
        elif c["tool"] == "create_template":
            _new_template(db, i, items, own)


def create(db: Session, title: str, changes, task_id: int | None = None, source: str = "mcp",
           goal_id: int | None = None, article_id: int | None = None) -> Proposal:
    from . import kb as K

    items = validate(changes)
    _look_inside(db, items)
    if article_id is None:
        article_id = next((c["args"].get("article_id") for c in items
                           if c["tool"] == "update_article" and isinstance(c["args"].get("article_id"), int)), None)
    if article_id is not None:
        a = K.get_article(db, article_id)
        for c in items:
            if c["tool"] == "update_article" and c["args"].get("article_id") == a.id:
                c["diff"] = K.edit_diff(a.body, c["args"].get("edits"), c["args"].get("body"))
    if task_id is not None:
        S.get_task(db, task_id)
    if goal_id is None:
        # вехи и значения целей без goal_id — карточка всё равно должна попасть на страницу цели
        goal_id = next((c["args"].get("goal_id") for c in items if isinstance(c["args"].get("goal_id"), int)), None)
    if goal_id is not None:
        from .goals import get_goal

        get_goal(db, goal_id)
    p = Proposal(title=S._title(title)[:200] or "Предложение Гермеса", task_id=task_id, changes=items, source=source,
                 goal_id=goal_id, article_id=article_id)
    db.add(p)
    db.flush()
    return p


def as_dict(p: Proposal) -> dict:
    return {"id": p.id, "title": p.title, "task_id": p.task_id, "goal_id": p.goal_id, "article_id": p.article_id,
            "outcome": p.outcome, "state": p.state, "source": p.source,
            "created_at": S._dt(p.created_at), "decided_at": S._dt(p.decided_at), "group_id": p.group_id,
            "error": p.error, "changes": [{"label": c["label"], "tool": c["tool"],
                                           "estimate_min": c["args"].get("estimate_min"),
                                           "why": c["args"].get("why") if isinstance(c["args"].get("why"), str) else None,
                                           "diff": c.get("diff"), "inside": c.get("inside"),
                                           "editable": next((k for k in EDITABLE_ARGS if isinstance(c["args"].get(k), str)), None)}
                                          for c in p.changes]}


def listing(db: Session, state: str | None = "pending", task_id: int | None = None, limit: int = 50) -> list[Proposal]:
    q = select(Proposal).order_by(Proposal.id.desc()).limit(limit)
    if state:
        q = q.where(Proposal.state == state)
    if task_id is not None:
        q = q.where(Proposal.task_id == task_id)
    return list(db.scalars(q))


def _resolve(v, results: list[dict]):
    m = REF.match(v) if isinstance(v, str) else None
    if not m:
        return v
    r = results[int(m.group(1))]
    if r is None:
        raise S.ServiceError(f"Пункт {m.group(1)} пропущен, а на него ссылается другой")
    rid = r.get("id") if isinstance(r, dict) else None
    if rid is None and isinstance(r, dict) and isinstance(r.get("task"), dict):
        rid = r["task"].get("id")
    if rid is None:
        raise S.ServiceError(f"У пункта {m.group(1)} нет id для ссылки")
    return rid


def accept(db: Session, pid: int, skip: list[int] | None = None, edits: dict | None = None) -> Proposal:
    """Применить предложение. skip — номера пунктов, которые убрали в «Изменить»; edits — {номер: новый текст}."""
    p = db.get(Proposal, pid)
    if p is None:
        raise S.NotFound("Предложение не найдено")
    if p.state != "pending":
        raise S.ServiceError("Предложение уже разобрано")
    skip = {int(i) for i in (skip or [])}
    edits = {int(k): str(v) for k, v in (edits or {}).items()}
    if len(skip) >= len(p.changes):
        raise S.ServiceError("Не осталось ни одного пункта — нажмите «Не надо»")
    who = S.Who("hermes", "web", "propose_changes")
    results: list[dict | None] = []
    try:
        with action(db, "hermes", "web", p.title, tool="propose_changes", detail="подтверждено вами") as act:
            for i, c in enumerate(p.changes):
                if i in skip:
                    results.append(None)
                    continue
                args = {k: _resolve(v, results) for k, v in c["args"].items()}
                if c["tool"] == "create_template":
                    args["steps"] = [{**s, "type": _resolve(s.get("type"), results)} for s in args["steps"]]
                if i in edits:
                    key = next((k for k in EDITABLE_ARGS if isinstance(c["args"].get(k), str)), None)
                    if key and edits[i].strip():
                        args[key] = edits[i].strip()
                try:
                    results.append(S.call_with(OPS[c["tool"]], db, who, body=args))
                except S.ServiceError as e:
                    raise S.ServiceError(f"«{c['label']}»: {e.message}") from e
            db.flush()
            gid = act.group_id
    except S.ServiceError as e:
        # всё или ничего: сбросить сделанное, а ошибку записать в само предложение (отдельной фиксацией)
        db.rollback()
        p = db.get(Proposal, pid)
        p.error = e.message[:300]
        db.commit()
        raise
    p.state, p.decided_at, p.group_id, p.error, p.outcome = "accepted", utcnow(), gid, None, None
    db.flush()
    return p


def reject(db: Session, pid: int) -> Proposal:
    p = db.get(Proposal, pid)
    if p is None:
        raise S.NotFound("Предложение не найдено")
    if p.state != "pending":
        raise S.ServiceError("Предложение уже разобрано")
    p.state, p.decided_at = "rejected", utcnow()
    db.flush()
    return p
