"""Изменяющие действия Гермеса — одно место для MCP-инструментов и для «Подтвердить».

OPS[name](db, who, **args) -> dict. MCP-инструмент вызывает действие сразу; предложение (propose_changes) хранит
список {tool, args, label} и применяет его целиком после «Подтвердить» — одной группой журнала.
"""
from __future__ import annotations

from datetime import timedelta
from typing import Callable

from sqlalchemy import select

from . import services as S
from .models import CARRY, TaskType


def brief(db, t):
    return S.task_brief(db, t, S._waiting_map(db, [t.id]).get(t.id))


def create_task(db, w, title: str = "", day=None, part=None, time=None, estimate_min=None, type_id=None,
                kind: str = "task", tag=None, until_day=None, repeat=None) -> dict:
    from .planned import check_not_past

    check_not_past(db, day)
    return brief(db, S.create_task(db, w, title, kind, day, until_day, part, time, estimate_min, type_id, tag,
                                   repeat=repeat))


def update_task(db, w, task_id: int, title=None, part=None, time=None, estimate_min=None, tag=None, hint=None,
                day=None, until_day=None, type_id=None) -> dict:
    fields = {k: v for k, v in dict(title=title, part=part, time=time, estimate_min=estimate_min, tag=tag, hint=hint,
                                    day=day, until_day=until_day, type_id=type_id).items() if v is not None}
    if not fields:
        raise S.ServiceError("Нечего менять")
    if day is not None:
        from .planned import check_not_past

        check_not_past(db, day)
    return brief(db, S.update_task(db, w, task_id, **fields))


def complete_task(db, w, task_id: int) -> dict:
    t, freed = S.complete_task(db, w, task_id)
    n = S.next_of(db, t) if t.repeat else None
    return {"task": brief(db, t), "freed": [{"id": x.id, "title": x.title} for x in freed],
            **({"next": {"id": n.id, "day": n.day.isoformat()}} if n is not None and n.day else {})}


def set_repeat(db, w, task_id: int, repeat=None) -> dict:
    return brief(db, S.set_repeat(db, w, task_id, repeat))


def skip_repeat(db, w, task_id: int) -> dict:
    return brief(db, S.skip_repeat(db, w, task_id))


def wait_answer(db, w, task_id: int, until, who: str = "") -> dict:
    return brief(db, S.wait_answer(db, w, task_id, until, who))


def answer_received(db, w, task_id: int) -> dict:
    return brief(db, S.answered(db, w, task_id))


def reopen_task(db, w, task_id: int) -> dict:
    return brief(db, S.reopen_task(db, w, task_id))


def plan_task(db, w, task_id: int, day, part=None, time=None) -> dict:
    return brief(db, S.plan_task(db, w, task_id, day, part, time))


def shift_chain(db, w, chain_id: int, days=None, to=None, from_task=None) -> dict:
    from . import chains as CH

    p = CH.shift(db, w, chain_id, from_task, days, to)
    return {"chain": p["chain"], "days": p["days"], "moved": [{"id": s["id"], "title": s["title"], "day": s["new_day"], "until_day": s["new_until"]}
                                                              for s in p["steps"] if s["moves"]], "late_milestones": p["late"]}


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


# ---------- новый тип задачи и новый шаблон цепочки: только предложением ----------

STEP_KEYS = ("title", "type", "day", "days", "part", "short", "wait")


def _whole(v, what: str, least: int, empty):
    if v in (None, ""):
        return empty
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise S.ServiceError(f"{what}: нужно целое число") from None
    if n < least:
        raise S.ServiceError(f"{what}: не меньше {least}")
    return n


def template_steps(steps) -> list[dict]:
    """Шаги шаблона из предложения → шаги Task Hub. day — день от запуска, первый 0 (без него — последний день
    прошлого шага); wait=false — шаг можно начать раньше, чем готов прошлый. type остаётся как прислали."""
    if not isinstance(steps, list) or not steps:
        raise S.ServiceError(f"steps — список шагов {{{', '.join(STEP_KEYS)}}}")
    out: list[dict] = []
    for k, s in enumerate(steps, 1):
        s = {"title": s} if isinstance(s, str) else s
        if not isinstance(s, dict):
            raise S.ServiceError(f"Шаг {k}: ждали объект {{{', '.join(STEP_KEYS)}}}")
        extra = [str(x) for x in s if x not in STEP_KEYS]
        if extra:
            raise S.ServiceError(f"Шаг {k}: нет поля {', '.join(extra)}. Можно: {', '.join(STEP_KEYS)}")
        title, prev = str(s.get("title") or "").strip(), out[-1] if out else None
        if not title and s.get("type") in (None, ""):
            raise S.ServiceError(f"Шаг {k}: нужно название или тип")
        if prev and s.get("wait") is False:
            prev["link_hard"] = False
        out.append({"title": title, "type": s.get("type"), "short": str(s.get("short") or ""), "link_hard": True,
                    "day_offset": _whole(s.get("day"), f"Шаг {k}, day", 0,
                                         prev["day_offset"] + prev["duration_days"] - 1 if prev else 0),
                    "duration_days": _whole(s.get("days"), f"Шаг {k}, days", 1, 1), "part": S._part(s.get("part"))})
    return out


def type_items(checklist) -> list[dict]:
    """Чек-лист типа из предложения: тексты или {text, estimate_min?, hermes_can?}."""
    out = [{"text": x} if isinstance(x, str) else x for x in checklist or []]
    if not all(isinstance(x, dict) and str(x.get("text") or "").strip() for x in out):
        raise S.ServiceError("checklist — список пунктов: текст или {text, estimate_min?, hermes_can?}")
    return [{**x, "text": str(x["text"]).strip(),
             "estimate_min": _whole(x.get("estimate_min"), "Пункт, estimate_min", 1, None)} for x in out]


def find_type(db, key) -> TaskType | None:
    """Тип по id или по названию, без учёта регистра."""
    if key in (None, ""):
        return None
    if str(key).isdigit():
        return S._get(db, TaskType, int(key), "Тип задачи")
    want = str(key).strip().lower()
    t = next((x for x in db.scalars(select(TaskType)) if x.name.strip().lower() == want), None)
    if t is None:
        raise S.ServiceError(f"Нет типа задачи «{key}»")
    return t


def create_type(db, w, name: str, default_title: str = "", hint: str = "", checklist=None, estimate_min=None,
                part=None) -> dict:
    t = S.create_type(db, w, name, default_title, hint, type_items(checklist),
                      _whole(estimate_min, "estimate_min", 1, None), part)
    db.flush()
    return {"id": t.id, "name": t.name}


def create_template(db, w, name: str, steps: list | None = None, description: str = "") -> dict:
    rows = []
    for s in template_steps(steps):
        t = find_type(db, s["type"])
        rows.append({**s, "type_id": t.id if t else None})
    tpl = S.create_template(db, w, name, description, rows)
    db.flush()
    return {"id": tpl.id, "name": tpl.name, "steps": len(rows)}


# ---------- свои реестры ----------

def _rec_out(db, rec) -> dict:
    from . import registries as R

    reg = R.get_registry(db, rec.registry_id)
    return {"registry": reg.name, **R.values_by_name(R.fields_of(db, rec.registry_id), rec, db)}


def _field_opts(db, kind: str, values=None, registry=None, repeat=None, remind=None) -> dict:
    from . import registries as R

    opts: dict = {}
    if values:
        opts["values"] = list(values)
    if kind == "ref":
        if registry in (None, ""):
            raise S.ServiceError("Для ссылки на запись укажите registry — на какой реестр ссылаться")
        opts["registry_id"] = R.find_registry(db, registry).id
    if repeat is not None:
        opts["repeat"] = repeat
    if remind is not None:
        opts["remind"] = remind
    return opts


def create_record(db, w, registry, values: dict | None = None) -> dict:
    from . import registries as R

    reg = R.find_registry(db, registry)
    rec = R.create_record(db, w, reg.id, values or {})
    db.flush()
    return _rec_out(db, rec)


def update_record(db, w, record_id: int, values: dict) -> dict:
    from . import registries as R

    if not values:
        raise S.ServiceError("Нечего менять")
    return _rec_out(db, R.update_record(db, w, record_id, values))


def delete_record(db, w, record_id: int) -> dict:
    from . import registries as R

    R.delete_records(db, w, [record_id])
    return {"deleted": record_id}


def mark_paid(db, w, record_id: int, field=None) -> dict:
    from . import registries as R

    return _rec_out(db, R.mark_paid(db, w, record_id, field))


def create_registry(db, w, name: str, fields: list | None = None) -> dict:
    from . import registries as R

    out = []
    for f in fields or []:
        if isinstance(f, str):
            f = {"name": f}
        if not isinstance(f, dict):
            raise S.ServiceError("Поле — {name, kind, values?, registry?, required?, unique?}")
        kind = f.get("kind", "text")
        out.append({"name": f.get("name", ""), "kind": kind, "required": bool(f.get("required")),
                    "unique": bool(f.get("unique")),
                    "opts": _field_opts(db, kind, f.get("values"), f.get("registry"), f.get("repeat"), f.get("remind"))})
    r = R.create_registry(db, w, name, out or None)
    return {"id": r.id, "name": r.name, "fields": [x.name for x in R.fields_of(db, r.id)]}


def add_field(db, w, registry, name: str, kind: str = "text", values: list | None = None, target=None,
              required: bool = False, unique: bool = False) -> dict:
    from . import registries as R

    reg = R.find_registry(db, registry)
    f = R.add_field(db, w, reg.id, name, kind, _field_opts(db, kind, values, target), required, unique)
    return {"id": f.id, "registry": reg.name, "name": f.name, "kind": f.kind}


# ---------- цели ----------

def _goal_out(db, g) -> dict:
    from . import goals as G

    e = G.evaluate(db, g, full=False)
    return {"id": g.id, "name": g.name, "digest": e["digest"]}


def create_goal(db, w, name: str, kind: str = "accum", target=None, unit: str = "", direction: str = "ge",
                deadline=None, start_value=None, period=None, since=None, source=None, rules: str = "",
                value=None, milestones=None) -> dict:
    from . import goals as G

    g = G.create_goal(db, w, name=name, kind=kind, target=target, unit=unit, direction=direction, deadline=deadline,
                      start_value=start_value, period=period, since=since, source=source, rules=rules, value=value,
                      milestones=milestones)
    return _goal_out(db, g)


def update_goal(db, w, goal_id: int, **fields) -> dict:
    from . import goals as G

    fields = {k: v for k, v in fields.items() if v is not None}
    if not fields:
        raise S.ServiceError("Нечего менять")
    return _goal_out(db, G.update_goal(db, w, goal_id, **fields))


def set_goal_value(db, w, goal_id: int, value, day=None, milestone_id=None, add: bool = False) -> dict:
    from . import goals as G

    G.set_value(db, w, goal_id, value, day, milestone_id, add)
    return _goal_out(db, G.get_goal(db, goal_id))


def set_milestone_done(db, w, milestone_id: int, done: bool = True) -> dict:
    from . import goals as G
    from .models import Milestone

    m = G.update_milestone(db, w, milestone_id, done=bool(done))
    return _goal_out(db, G.get_goal(db, db.get(Milestone, m.id).goal_id))


def create_milestone(db, w, goal_id: int, name: str, day, note: str = "", why: str = "", measure=None,
                     links=None) -> dict:
    from . import goals as G

    m = G.create_milestone(db, w, goal_id, name, day, note, why, measure, links)
    return {"id": m.id, "name": m.name, "day": m.day.isoformat()}


def update_milestone(db, w, milestone_id: int, **fields) -> dict:
    from . import goals as G

    fields = {k: v for k, v in fields.items() if v is not None}
    if not fields:
        raise S.ServiceError("Нечего менять")
    m = G.update_milestone(db, w, milestone_id, **fields)
    return {"id": m.id, "name": m.name, "day": m.day.isoformat(), "done": m.done}


def delete_milestone(db, w, milestone_id: int) -> dict:
    from . import goals as G

    G.delete_milestone(db, w, milestone_id)
    return {"deleted": milestone_id}


# ---------- справочник ----------

def _art_out(a) -> dict:
    return {"id": a.id, "title": a.title, "version": a.version}


def create_article(db, w, title: str, kind: str = "guide", section: str = "", body: str = "", note: str = "") -> dict:
    from . import kb as K

    return _art_out(K.create_article(db, w, title, kind, section, body, note))


def update_article(db, w, article_id: int, edits=None, body=None, title=None, why: str = "", note: str = "") -> dict:
    from . import kb as K

    return _art_out(K.update_article(db, w, article_id, edits, body, title, why, note))


def link_article(db, w, article_id: int, target: str, target_id: int) -> dict:
    from . import kb as K

    return K.link(db, w, article_id, target, target_id)


def comment_article(db, w, article_id: int, text: str, task_id=None) -> dict:
    from . import kb as K

    c = K.add_comment(db, w, article_id, text, task_id)
    return {"id": c.id, "article_id": c.article_id}


OPS: dict[str, Callable[..., dict]] = {f.__name__: f for f in (
    create_task, update_task, complete_task, reopen_task, set_repeat, skip_repeat, wait_answer, answer_received, plan_task, shift_chain, move_to_backlog, archive_task, resolve_carry,
    add_checklist_item, check_item, add_done_note, add_comment, link_tasks, run_template, create_type, create_template,
    create_record, update_record, delete_record, mark_paid, create_registry, add_field,
    create_goal, update_goal, set_goal_value, create_milestone, update_milestone, delete_milestone,
    create_article, update_article, link_article, comment_article,
)}
