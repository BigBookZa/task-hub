"""Действия с цепочкой целиком (1.9.11): сдвиг шагов и шаблон из цепочки.

Сдвиг. Выбранный шаг и незакрытые после него переезжают на одно и то же число дней, промежутки сохраняются; сделанные стоят.
Текущий шаг, который уже идёт несколько дней, начала не меняет — двигается его конец; тот, что ждёт предыдущие, ещё не
начат, даже если его дни наступили, и переезжает целиком. Перенесли один шаг — rest() говорит, сколько ещё
можно сдвинуть вслед, а join пишет этот сдвиг в ту же группу журнала: «Отменить» возвращает всё сразу.

Шаблон из цепочки. Дни шагов — как вышло или как планировали, с собой — чек-листы, подсказки, статьи. Чек-лист или подсказка
разошлись с типом задачи — заводится отдельный тип, прежний не меняется."""
from __future__ import annotations

import re
from datetime import date, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from . import services as S
from .history import action
from .models import ARCHIVED, CARRY, DONE, PLANNED, Article, ArticleLink, Chain, ChainTemplate, Change, Link, Task, TaskType, TemplateStep


def _days(n: int) -> str:
    n = abs(n)
    return "день" if n % 10 == 1 and n % 100 != 11 else "дня" if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else "дней"


def _steps_word(n: int) -> str:
    return "шаг" if n % 10 == 1 and n % 100 != 11 else "шага" if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else "шагов"


def _tasks(ch: Chain) -> list[Task]:
    return sorted(ch.tasks, key=lambda t: (t.chain_pos or 0, t.id))


def _open(t: Task) -> bool:
    return t.state not in (DONE, ARCHIVED)


# ---------- сдвиг ----------

def _going(t: Task, tasks: list[Task], today: date) -> bool:
    """Многодневный шаг уже идёт: он первый незакрытый в цепочке, и начался раньше сегодняшнего дня."""
    return t is next((x for x in tasks if _open(x)), None) and bool(t.until_day) and t.day < today <= t.until_day


def _moved(t: Task, n: int, going: bool) -> tuple[date, date | None]:
    d = timedelta(days=n)
    if going:  # начало было, двигается конец
        return t.day, t.until_day + d
    return t.day + d, t.until_day + d if t.until_day else None


def _least(t: Task, today: date, going: bool) -> int:
    """На сколько самое меньшее, чтобы шаг не остался в прошлом."""
    return (today - (t.until_day if going else t.day)).days


def _late(db: Session, chain_id: int, end: date | None) -> list[dict]:
    """Вехи целей, к которым цепочка не успевает."""
    from .goals import chain_milestones

    return [{"id": m["id"], "name": m["name"], "day": m["day"], "over": (end - date.fromisoformat(m["day"])).days}
            for m in chain_milestones(db, chain_id) if end and not m["done"] and date.fromisoformat(m["day"]) < end]


def shift_plan(db: Session, chain_id: int, from_task: int | None = None, days: int | None = None, to=None, after: int | None = None) -> dict:
    """Что получится. from_task — с какого шага (по умолчанию первый незакрытый), after — только шаги после этого."""
    ch, today = S._get(db, Chain, chain_id, "Цепочка"), S.today(db)
    tasks = _tasks(ch)
    can = [t for t in tasks if _open(t) and t.day]
    first = after or from_task
    if first:
        at = next((k for k, t in enumerate(tasks) if t.id == first), None)
        if at is None:
            raise S.ServiceError("Такого шага в цепочке нет")
        if from_task and tasks[at] not in can:
            raise S.ServiceError("Этот шаг не сдвинуть: он сделан или без даты")
        can = [t for t in tasks[at + (1 if after else 0):] if t in can]
    if not can:
        raise S.ServiceError("Сдвигать нечего: у оставшихся шагов нет дат")
    going = {t.id: _going(t, tasks, today) for t in can}
    least = max(_least(t, today, going[t.id]) for t in can)
    if to is not None:
        days = (S._day(to) - can[0].day).days
    n = int(days or 0)
    late = next((t for t in can if n < _least(t, today, going[t.id])), None)
    error = None
    if n and late is not None:
        error = f"Шаг «{late.title}» остался бы в прошлом: сдвиньте на {least} {_days(least)} или больше" if least > 0 else f"Шаг «{late.title}» попал бы в прошлое"
    move = {t.id: _moved(t, n, going[t.id]) for t in can}
    ends = [move[t.id][1] or move[t.id][0] if t.id in move else t.until_day or t.day for t in tasks if t.state != ARCHIVED and t.day]
    return {"chain": {"id": ch.id, "name": ch.name}, "days": n, "count": len(can), "from": can[0].id, "min_days": least, "error": error,
            "late": _late(db, ch.id, max(ends, default=None)),
            "steps": [{"id": t.id, "pos": k + 1, "title": t.title, "state": t.state, "moves": t.id in move,
                       "day": S.jsonable(t.day), "until_day": S.jsonable(t.until_day),
                       "new_day": S.jsonable(move[t.id][0] if t.id in move else t.day),
                       "new_until": S.jsonable(move[t.id][1] if t.id in move else t.until_day)}
                      for k, t in enumerate(tasks)]}


def shift(db: Session, who: S.Who, chain_id: int, from_task: int | None = None, days: int | None = None, to=None,
          after: int | None = None, join: str | None = None) -> dict:
    p = shift_plan(db, chain_id, from_task, days, to, after)
    if not p["days"]:
        raise S.ServiceError("Выберите, на сколько сдвинуть")
    if p["error"]:
        raise S.ServiceError(p["error"])
    n = p["days"]
    joined = _joinable(db, who, join, after)
    k = p["count"] + (1 if joined else 0)
    summary = f"Сдвинул {k} {_steps_word(k)} цепочки «{p['chain']['name']}» на {abs(n)} {_days(n)}{' раньше' if n < 0 else ''}"
    w = who.with_tool("chains.shift")
    with action(db, w.actor, w.source, summary, tool=w.tool, group=joined):
        for s in p["steps"]:
            if s["moves"]:
                t = db.get(Task, s["id"])
                t.day = date.fromisoformat(s["new_day"])
                t.until_day = date.fromisoformat(s["new_until"]) if s["new_until"] else None
                if t.state == CARRY:
                    t.state = PLANNED
    if joined:
        db.execute(update(Change).where(Change.group_id == joined).values(summary=summary, tool=w.tool))
    return p


def _joinable(db: Session, who: S.Who, group: str | None, task_id: int | None) -> str | None:
    """Перенос шага, к которому присоединяется сдвиг остальных: своё неоткаченное действие, где менялся день этого шага."""
    if not group or not task_id:
        return None
    rows = list(db.scalars(select(Change).where(Change.group_id == group)))
    ok = rows and all(c.actor == who.actor and not c.undone_by and not c.undo_of for c in rows) and any(
        c.entity == "task" and c.entity_id == str(task_id) and "day" in (c.after or {}) for c in rows)
    return group if ok else None


def rest(db: Session, t: Task, was: date | None) -> dict | None:
    """Шаг цепочки перенесли с дня was: сколько шагов после него можно сдвинуть на столько же дней."""
    if t.chain_id is None or was is None or t.day is None or t.day == was or not _open(t):
        return None
    n = (t.day - was).days
    try:
        p = shift_plan(db, t.chain_id, days=n, after=t.id)
    except S.ServiceError:
        return None
    return None if p["error"] else {"chain_id": t.chain_id, "chain": t.chain.name, "days": n, "count": p["count"]}


# ---------- шаблон из цепочки ----------

def _planned(db: Session, t: Task) -> tuple[date, date | None] | None:
    """День шага, каким его поставили вместе с цепочкой: из истории, перенос потом не считается."""
    day = until = None
    linked = False
    got = None
    for c in db.scalars(select(Change).where(Change.entity == "task", Change.entity_id == str(t.id), Change.undone_by.is_(None),
                                             Change.undo_of.is_(None)).order_by(Change.id)):
        if got and c.group_id != got:
            break
        x = c.after or {}
        day, until = x.get("day", day), x.get("until_day", until)
        linked = linked or x.get("chain_id") == t.chain_id
        if linked and day and not got:
            got = c.group_id
    if not got:
        return (t.day, t.until_day) if t.day else None
    return date.fromisoformat(day), date.fromisoformat(until) if until else None


def _fact(db: Session, tasks: list[Task], hard: dict[int, bool]) -> list[tuple[date, date] | None]:
    """Как вышло: сделанный шаг кончился в день «Готово», а начался не раньше, чем освободился от прошлого."""
    tz, out, prev = S.tzinfo(db), [], None
    for t in tasks:
        if t.state == DONE and t.done_at:
            end = t.done_at.replace(tzinfo=timezone.utc).astimezone(tz).date()
            start = min(t.day or end, end)
            if prev and hard.get(t.id):
                start = min(max(start, prev), end)
            out.append((start, end))
            prev = end
        elif t.day:
            out.append((t.day, t.until_day or t.day))
            prev = t.until_day or t.day
        else:
            out.append(None)
    return out


def _offsets(spans: list[tuple[date, date | None] | None]) -> tuple[list[dict], int]:
    known = [s for s in spans if s]
    base = min((s[0] for s in known), default=None)
    out, last = [], 0
    for s in spans:
        off, dur = ((s[0] - base).days, ((s[1] or s[0]) - s[0]).days + 1) if s else (last, 1)
        out.append({"day_offset": off, "duration_days": max(1, dur)})
        last = off + max(1, dur) - 1
    return out, max((x["day_offset"] + x["duration_days"] for x in out), default=0)


def _number(ch: Chain, tasks: list[Task]) -> dict | None:
    """Число, вместо которого в шаблоне встанет {N}: с которым цепочку запускали, а у собранной вручную — которое стоит в
    названиях хотя бы двух шагов."""
    n = str((ch.params or {}).get("N") or "").strip()
    if n:
        return {"value": n, "sure": True} if any(_with_n(t.title, n) != t.title for t in tasks) else None
    seen: dict[str, int] = {}
    for t in tasks:
        for x in set(re.findall(r"(?<![\d.,:])\d{2,6}(?![\d.,:]*\d)", t.title)):
            seen[x] = seen.get(x, 0) + 1
    best = max(seen, key=lambda x: (seen[x], len(x)), default=None)
    return {"value": best, "sure": False} if best and seen[best] > 1 else None


def _with_n(text: str, n: str | None) -> str:
    return re.sub(rf"(?<![\d.,:]){re.escape(n)}(?![\d.,:]*\d)", "{N}", text) if n else text


def _items(t: Task) -> list[dict]:
    return [{"text": i.text, "estimate_min": i.estimate_min or None, "hermes_can": bool(i.hermes_can)} for i in t.checklist if i.parent_id is None]


def _same_type(t: Task, tt: TaskType, n: str | None) -> bool:
    """Чек-лист и подсказка шага — как у его типа: отдельный тип не нужен."""
    mine = [(i["text"], i["estimate_min"]) for i in _items(t)]
    its = [(S.subst(x.get("text", ""), n)[:500], x.get("estimate_min") or None) for x in tt.checklist or []]
    return mine == its and (not (t.hint or "").strip() or t.hint.strip() == (tt.hint or "").strip())


def _article(db: Session, t: Task) -> Article | None:
    """Статья шага: своя у задачи, иначе — та, что стояла у шага прежнего шаблона. Статью типа несёт сам тип."""
    aid = db.scalar(select(ArticleLink.article_id).where(ArticleLink.target == "task", ArticleLink.target_id == t.id).order_by(ArticleLink.id).limit(1))
    if aid is None and t.chain and t.chain.template_id:
        aid = db.scalar(select(TemplateStep.article_id).where(TemplateStep.template_id == t.chain.template_id, TemplateStep.pos == t.chain_pos).limit(1))
    return db.get(Article, aid) if aid else None


def _source(db: Session, chain_id: int) -> tuple[Chain, list[Task], dict[int, bool]]:
    ch = S._get(db, Chain, chain_id, "Цепочка")
    tasks = [t for t in _tasks(ch) if t.state != ARCHIVED]
    if not tasks:
        raise S.ServiceError("В цепочке нет задач — шаблон делать не из чего")
    hard = {}
    for a, b in zip(tasks, tasks[1:]):
        hard[b.id] = bool(db.scalar(select(Link.hard).where(Link.blocker_id == a.id, Link.blocked_id == b.id)))
    return ch, tasks, hard


def draft(db: Session, chain_id: int) -> dict:
    """Что станет шаблоном: шаги, дни обоих видов и что пойдёт с собой."""
    ch, tasks, hard = _source(db, chain_id)
    num = _number(ch, tasks)
    n = str((ch.params or {}).get("N") or "") or None
    fact, fact_days = _offsets(_fact(db, tasks, hard))
    plan, plan_days = _offsets([_planned(db, t) for t in tasks])
    done = all(t.state == DONE for t in tasks)
    steps = []
    for k, t in enumerate(tasks):
        a, tt = _article(db, t), t.type
        own = not _same_type(t, tt, n) if tt else bool(t.checklist or t.hint or t.estimate_min)
        steps.append({"pos": k + 1, "title": t.title, "title_n": _with_n(t.title, num["value"]) if num else t.title,
                      "fact": fact[k], "plan": plan[k], "items": len(_items(t)), "subitems": any(i.parent_id for i in t.checklist),
                      "hint": bool((t.hint or "").strip() or (tt and tt.hint)), "article": a.title if a else tt and tt.article_id and db.get(Article, tt.article_id).title or None,
                      "type": tt.name if tt else None, "new_type": own})
    return {"chain": {"id": ch.id, "name": ch.name}, "done": done, "prefer": "fact" if done else "plan",
            "fact_days": fact_days, "plan_days": plan_days, "n": num, "steps": steps}


def make_template(db: Session, who: S.Who, chain_id: int, name: str, days: str = "plan", titles: list[str] | None = None,
                  use_n: bool = False) -> ChainTemplate:
    if days not in ("fact", "plan"):
        raise S.ServiceError("Дни шагов: fact или plan")
    ch, tasks, hard = _source(db, chain_id)
    if titles is not None and len(titles) != len(tasks):
        raise S.ServiceError("Шаги цепочки с тех пор изменились — откройте окно заново")
    num = _number(ch, tasks) if use_n else None
    v = num["value"] if num else None
    was_n = str((ch.params or {}).get("N") or "") or None
    spans = _fact(db, tasks, hard) if days == "fact" else [_planned(db, t) for t in tasks]
    when, _ = _offsets(spans)
    title = S._title(name)[:200]
    with S._act(db, who, "templates.create", f"Сделал шаблон «{title}» из цепочки «{ch.name}»", f"{len(tasks)} {_steps_word(len(tasks))}"):
        steps, made = [], {}
        for k, t in enumerate(tasks):
            head = (titles[k] if titles else "").strip() or _with_n(t.title, v)
            tt, a = t.type, _article(db, t)
            if tt is None and (t.checklist or t.hint or t.estimate_min) or tt is not None and not _same_type(t, tt, was_n):
                items = [{**i, "text": _with_n(i["text"], v)} for i in _items(t)]
                hint = (t.hint or "").strip() or (tt.hint if tt else "")
                # у шага на несколько дней оценка задачи — на всё время, у типа — на день
                per_day = round(t.estimate_min / when[k]["duration_days"]) if t.estimate_min else None
                key = (tt.id if tt else head, hint, per_day, str(items))
                if key not in made:
                    made[key] = S.create_type(db, who, f"{tt.name} — {title}" if tt else head.replace("{N}", "N"),
                                              head, hint, items, per_day, t.part)
                    db.flush()
                    if tt is not None and tt.article_id:
                        made[key].article_id = tt.article_id
                tt = made[key]
            steps.append({"type_id": tt.id if tt else None, "title": head, "short": t.step_label or "", **when[k], "part": t.part,
                          "link_hard": hard[tasks[k + 1].id] if k + 1 < len(tasks) else True, "article_id": a.id if a else None})
        tpl = S.create_template(db, who, title, f"Из цепочки «{ch.name}»", steps)
    return tpl
