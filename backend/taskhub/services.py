"""Сервисы ядра. И веб-API, и MCP меняют данные только через эти функции: так у каждого изменения есть автор,
источник и запись в истории (см. history.action)."""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import clock
from . import repeat as R
from .history import action, jsonable
from .models import (
    ARCHIVED, BACKLOG, CARRY, DONE, PARTS, PLANNED, ArticleLink, Chain, ChainTemplate, Change, ChecklistItem, Comment, HintVersion,
    Link, Milestone, Setting, Task, TaskType, TemplateStep, utcnow,
)


@dataclass(frozen=True)
class Who:
    actor: str = "me"  # me | hermes | system
    source: str = "web"  # web | chat | telegram | schedule | mcp (не видно откуда) | api
    tool: str | None = None

    def with_tool(self, tool: str) -> Who:
        return Who(self.actor, self.source, self.tool or tool)


ME = Who()
SYSTEM = Who("system", "schedule")


class ServiceError(Exception):
    status = 400

    def __init__(self, message: str, **extra):
        super().__init__(message)
        self.message = message
        self.extra = extra


def call_with(fn, *args, body: dict | None = None):
    """Вызвать сервис с полями из запроса. Лишнее или пропущенное поле — понятная ошибка 400, а не TypeError и 500."""
    import inspect

    body = body if isinstance(body, dict) else {}
    params = inspect.signature(fn).parameters
    if not any(p.kind is p.VAR_KEYWORD for p in params.values()):
        names = {n for n, p in params.items() if p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)}
        extra = sorted(set(body) - names)
        if extra:
            allowed = sorted(names - set(list(params)[:len(args)]))
            raise ServiceError(f"Неизвестное поле: {', '.join(extra)}. Можно: {', '.join(allowed)}")
    taken = set(list(params)[:len(args)]) | set(body)
    missing = [n for n, p in params.items() if p.default is p.empty and n not in taken
               and p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)]
    if missing:
        raise ServiceError(f"Не хватает поля: {', '.join(missing)}")
    return fn(*args, **body)


class NotFound(ServiceError):
    status = 404


class Blocked(ServiceError):
    status = 409


def _act(db: Session, who: Who, tool: str, summary: str, detail: str | None = None):
    w = who.with_tool(tool)
    return action(db, w.actor, w.source, summary, tool=w.tool, detail=detail)


def _get(db: Session, model, id_, what: str):
    obj = db.get(model, id_)
    if obj is None:
        raise NotFound(f"{what} не найдена" if what.endswith("а") else f"{what} не найден")
    return obj


def _title(s: str | None) -> str:
    s = (s or "").strip()
    if not s:
        raise ServiceError("Название не может быть пустым")
    return s[:300]


def _part(p: str | None) -> str | None:
    if p in (None, ""):
        return None
    if p not in PARTS:
        raise ServiceError("Часть дня: morning, day или evening")
    return p


def _time(t: str | None) -> str | None:
    if t in (None, ""):
        return None
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t):
        raise ServiceError("Время в формате ЧЧ:ММ")
    return t


def _day(d) -> date | None:
    if d in (None, ""):
        return None
    if isinstance(d, date):
        return d
    try:
        return date.fromisoformat(str(d))
    except ValueError as e:
        raise ServiceError("Дата в формате ГГГГ-ММ-ДД") from e


def subst(text: str, n) -> str:
    return text.replace("{N}", str(n)) if n not in (None, "") else text


# ---------------- настройки ----------------

DEFAULTS: dict = {
    "tz": "Asia/Yekaterinburg",
    "parts": {"morning": ["08:00", "12:00"], "day": ["12:00", "18:00"], "evening": ["18:00", "23:00"]},
    "carry_at": "00:00",
    "digest_morning": "08:30",
    "digest_morning_on": True,
    "digest_evening": "21:00",
    "digest_evening_on": True,
    "quiet": ["23:00", "08:00"],
    "pay_remind_days": 0,  # задача и напоминание об оплате — в день платежа
    "remind_min": 10,  # за сколько минут до времени задачи написать в Telegram; 0 — не напоминать
    "notify_unblocked": True,
    "warmup_part": "morning",
    "hermes_bulk_limit": 5,
    "hermes_delete": "ask",
    "hermes_kb": "propose",
    "goal_push": "daily",
    "tone": "short",
}


_HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
CHOICES = {"warmup_part": PARTS, "hermes_delete": ("ask", "allow"), "hermes_kb": ("propose", "allow"),
           "goal_push": ("soft", "daily", "hard"), "tone": ("short", "detailed")}
BOOLS = ("digest_morning_on", "digest_evening_on", "notify_unblocked")
INTS = {"pay_remind_days": (0, 60), "remind_min": (0, 120), "hermes_bulk_limit": (1, 100)}


def _hhmm(v) -> bool:
    return isinstance(v, str) and bool(_HHMM.fullmatch(v))


def setting_error(key: str, v) -> str | None:
    """Почему значение настройки не годится (None — годится). Неверное значение не сохраняется и не роняет запуск."""
    if key == "tz":
        try:
            ZoneInfo(str(v))
            return None
        except Exception:
            return "Неизвестный часовой пояс"
    if key in ("carry_at", "digest_morning", "digest_evening"):
        return None if _hhmm(v) else "Время в формате ЧЧ:ММ"
    if key == "quiet":
        return None if isinstance(v, list) and len(v) == 2 and all(map(_hhmm, v)) else "Тихие часы — два времени ЧЧ:ММ"
    if key == "parts":
        ok = (isinstance(v, dict) and set(v) == set(PARTS)
              and all(isinstance(x, list) and len(x) == 2 and all(map(_hhmm, x)) for x in v.values()))
        return None if ok else "Части дня — утро, день и вечер: начало и конец ЧЧ:ММ"
    if key in BOOLS:
        return None if isinstance(v, bool) else "Ожидается да или нет"
    if key in INTS:
        lo, hi = INTS[key]
        return None if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi else f"Число от {lo} до {hi}"
    if key in CHOICES:
        return None if v in CHOICES[key] else "Одно из: " + ", ".join(CHOICES[key])
    return None


def get_settings(db: Session) -> dict:
    out = dict(DEFAULTS)
    for s in db.scalars(select(Setting)):
        if s.key in DEFAULTS and setting_error(s.key, s.value) is None:
            out[s.key] = s.value
    return out


def update_settings(db: Session, who: Who, values: dict) -> dict:
    if not isinstance(values, dict):
        raise ServiceError("Настройки — объект {название: значение}")
    unknown = [k for k in values if k not in DEFAULTS]
    if unknown:
        raise ServiceError(f"Нет такой настройки: {', '.join(unknown)}")
    for k, v in values.items():
        e = setting_error(k, v)
        if e:
            raise ServiceError(f"Настройка {k}: {e}")
    with _act(db, who, "settings.update", "Изменил настройки", ", ".join(values)):
        for k, v in values.items():
            s = db.get(Setting, k)
            if s is None:
                db.add(Setting(key=k, value=v))
            else:
                s.value = v
    return get_settings(db)


def tzinfo(db: Session) -> ZoneInfo:
    return ZoneInfo(get_settings(db)["tz"])


def today(db: Session) -> date:
    return clock.today(tzinfo(db))


# ---------------- блокировки ----------------

def blockers_of(db: Session, task_id: int) -> list[tuple[Link, Task]]:
    rows = db.execute(
        select(Link, Task).join(Task, Task.id == Link.blocker_id).where(Link.blocked_id == task_id).order_by(Link.id)
    ).all()
    return [(l, t) for l, t in rows]


def blocks_of(db: Session, task_id: int) -> list[tuple[Link, Task]]:
    rows = db.execute(
        select(Link, Task).join(Task, Task.id == Link.blocked_id).where(Link.blocker_id == task_id).order_by(Link.id)
    ).all()
    return [(l, t) for l, t in rows]


def waiting_for(db: Session, task_id: int) -> list[Task]:
    """Невыполненные блокирующие задачи с жёсткой связью."""
    return [t for l, t in blockers_of(db, task_id) if l.hard and t.state != DONE]


def _waiting_map(db: Session, ids: list[int]) -> dict[int, list[dict]]:
    if not ids:
        return {}
    rows = db.execute(
        select(Link.blocked_id, Link.hard, Task.id, Task.title, Task.state)
        .join(Task, Task.id == Link.blocker_id)
        .where(Link.blocked_id.in_(ids), Task.state != DONE)
    ).all()
    out: dict[int, list[dict]] = {}
    for blocked_id, hard, tid, title, state in rows:
        out.setdefault(blocked_id, []).append({"id": tid, "title": title, "hard": hard})
    return out


# ---------------- сериализация ----------------

def _dt(v: datetime | None) -> str | None:
    return v.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z") if v else None


def effective_hint(db: Session, t: Task) -> dict | None:
    if t.hint:
        return {"text": t.hint, "source": "own", "type": None, "version": None}
    if t.type is None or not t.type.hint:
        return None
    text, version = t.type.hint, t.type.hint_version
    if t.state == DONE and t.hint_version and t.hint_version < t.type.hint_version:
        old = db.scalar(select(HintVersion).where(HintVersion.type_id == t.type_id, HintVersion.version == t.hint_version))
        if old is not None:
            text, version = old.text, old.version
    return {"text": text, "source": "type", "type": t.type.name, "version": version, "latest": t.type.hint_version}


def checklist_tree(items: list[ChecklistItem]) -> list[dict]:
    tops = [i for i in items if i.parent_id is None]
    kids: dict[int, list[ChecklistItem]] = {}
    for i in items:
        if i.parent_id is not None:
            kids.setdefault(i.parent_id, []).append(i)

    def one(i: ChecklistItem) -> dict:
        return {"id": i.id, "text": i.text, "done": i.done, "estimate_min": i.estimate_min, "done_note": i.done_note,
                "assignee": i.assignee, "hermes_can": i.hermes_can, "pos": i.pos}

    out = []
    for i in tops:
        d = one(i)
        ch = sorted(kids.get(i.id, []), key=lambda x: (x.pos, x.id))
        d["children"] = [one(c) for c in ch]
        d["progress"] = [sum(c.done for c in ch), len(ch)] if ch else None
        out.append(d)
    return out


def checklist_summary(items: list[ChecklistItem]) -> dict | None:
    tops = [i for i in items if i.parent_id is None]
    if not tops:
        return None
    left = sum((i.estimate_min or 0) for i in tops if not i.done)
    return {"done": sum(i.done for i in tops), "total": len(tops), "hermes": sum(i.assignee == "hermes" for i in tops),
            "left_min": left, "est_min": sum((i.estimate_min or 0) for i in tops)}


def chain_ref(db: Session, t: Task) -> dict | None:
    if t.chain_id is None:
        return None
    total = db.scalar(select(func.count()).select_from(Task).where(Task.chain_id == t.chain_id)) or 0
    pos = db.scalar(
        select(func.count()).select_from(Task).where(Task.chain_id == t.chain_id, Task.chain_pos <= (t.chain_pos or 0))
    )
    return {"id": t.chain_id, "name": t.chain.name, "pos": pos, "total": total, "label": t.step_label}


def task_brief(db: Session, t: Task, waiting: list[dict] | None = None) -> dict:
    return {
        "id": t.id, "title": t.title, "kind": t.kind, "state": t.state, "day": jsonable(t.day),
        "until_day": jsonable(t.until_day), "part": t.part, "time": t.time, "estimate_min": t.estimate_min,
        "tag": t.tag, "type": {"id": t.type.id, "name": t.type.name} if t.type else None, "chain": chain_ref(db, t),
        "carried_from": jsonable(t.carried_from), "carry_count": t.carry_count, "checklist": checklist_summary(t.checklist),
        "waiting": waiting or [], "created_at": _dt(t.created_at), "done_at": _dt(t.done_at), "sort": t.sort,
        "repeat": R.view(t.repeat, today(db)) if t.repeat else None, "missed": t.missed or 0,
        "wait": {"since": t.wait_since.isoformat(), "who": t.wait_for} if t.wait_since and t.state != DONE else None,
    }


def task_full(db: Session, t: Task) -> dict:
    d = task_brief(db, t, _waiting_map(db, [t.id]).get(t.id))
    d["hint"] = effective_hint(db, t)
    d["own_hint"] = t.hint
    d["items"] = checklist_tree(list(t.checklist))
    d["comments"] = [{"id": c.id, "author": c.author, "text": c.text, "at": _dt(c.created_at)} for c in t.comments]
    d["blocked_by"] = [{"id": b.id, "title": b.title, "state": b.state, "hard": l.hard, "link_id": l.id}
                       for l, b in blockers_of(db, t.id)]
    d["blocks"] = [{"id": b.id, "title": b.title, "state": b.state, "hard": l.hard, "link_id": l.id}
                   for l, b in blocks_of(db, t.id)]
    d["chain_steps"] = chain_steps(db, t.chain) if t.chain else []
    d["history_count"] = db.scalar(
        select(func.count(func.distinct(Change.group_id))).where(Change.task_id == t.id)
    ) or 0
    from .kb import task_articles

    d["articles"] = task_articles(db, t)
    return d


# ---------------- задачи ----------------

def get_task(db: Session, task_id: int) -> Task:
    return _get(db, Task, task_id, "Задача")


def _apply_type(t: Task, tt: TaskType, n=None) -> None:
    if not t.estimate_min and tt.estimate_min:
        t.estimate_min = tt.estimate_min
    if not t.part and tt.part:
        t.part = tt.part
    for k, it in enumerate(tt.checklist or []):
        t.checklist.append(ChecklistItem(
            pos=k + 1, text=subst(it.get("text", ""), n)[:500], estimate_min=it.get("estimate_min"),
            hermes_can=bool(it.get("hermes_can")),
        ))


def create_task(db: Session, who: Who, title: str = "", kind: str = "task", day=None, until_day=None, part=None,
                time=None, estimate_min: int | None = None, type_id: int | None = None, tag: str | None = None,
                hint: str | None = None, repeat: dict | None = None) -> Task:
    if kind not in ("task", "idea"):
        raise ServiceError("Вид: task или idea")
    if repeat and kind == "idea":
        raise ServiceError("Повторять можно задачу, а не идею")
    tt = _get(db, TaskType, type_id, "Тип задачи") if type_id else None
    if not (title or "").strip() and tt is not None:
        title = tt.default_title or tt.name
    d = _day(day)
    if kind == "idea":
        d = None
    if repeat and d is None:
        d = _rule_day(db, repeat)
    rule = _rule(repeat, d) if repeat else None
    t = Task(
        title=_title(title), kind=kind, state=PLANNED if d else BACKLOG, day=d, until_day=_day(until_day) if d else None,
        part=_part(part), time=_time(time), estimate_min=estimate_min, type_id=tt.id if tt else None,
        tag=(tag or None), hint=(hint or None), repeat=rule,
    )
    what = "идею" if kind == "idea" else "задачу"
    with _act(db, who, "tasks.create", f"Создал {what} «{t.title}»",
              ", ".join(x for x in (f"на {d:%d.%m}" if d else "", R.text(rule) if rule else "") if x) or None):
        db.add(t)
        if tt is not None:
            t.type = tt
            _apply_type(t, tt)
        db.flush()
    return t


MAX_BULK = 100


def create_tasks(db: Session, who: Who, rows: list) -> list[Task]:
    """Несколько задач разом (вставленный список). Одна группа истории: «Отменить» убирает все. Ошибка в любой строке —
    не создаётся ни одной."""
    if not isinstance(rows, list) or not rows:
        raise ServiceError("Нет ни одной задачи")
    n = len(rows)
    if n > MAX_BULK:
        raise ServiceError(f"За раз — не больше {MAX_BULK} задач, а здесь {n}")
    word = "задач" if n % 10 in (0, 5, 6, 7, 8, 9) or 10 < n % 100 < 20 else "задачу" if n % 10 == 1 else "задачи"
    names = "; ".join(str(r.get("title") or "").strip() for r in rows if isinstance(r, dict))
    out = []
    with _act(db, who, "tasks.create", f"Создал списком {n} {word}", names[:200]):
        for k, r in enumerate(rows, 1):
            try:
                out.append(call_with(create_task, db, who, body=r))
            except ServiceError as e:
                raise ServiceError(f"Строка {k}: {e.message}") from e
    return out


EDITABLE = {"title", "part", "time", "estimate_min", "tag", "hint", "type_id", "day", "until_day", "kind"}


def update_task(db: Session, who: Who, task_id: int, **fields) -> Task:
    t = get_task(db, task_id)
    bad = set(fields) - EDITABLE
    if bad:
        raise ServiceError(f"Нельзя менять: {', '.join(sorted(bad))}")
    with _act(db, who, "tasks.update", f"Изменил задачу «{t.title}»", ", ".join(sorted(fields))):
        for k, v in fields.items():
            if k == "title":
                t.title = _title(v)
            elif k == "part":
                t.part = _part(v)
            elif k == "time":
                t.time = _time(v)
            elif k == "estimate_min":
                t.estimate_min = int(v) if v not in (None, "") else None
            elif k in ("tag", "hint"):
                setattr(t, k, (v or None))
            elif k == "kind":
                if v not in ("task", "idea"):
                    raise ServiceError("Вид: task или idea")
                if v == "idea" and t.repeat:
                    raise ServiceError("Сначала уберите повтор: идеи не повторяются")
                t.kind = v
            elif k == "type_id":
                tt = _get(db, TaskType, v, "Тип задачи") if v else None
                t.type_id = tt.id if tt else None
                if tt is not None and not t.checklist:
                    t.type = tt
                    _apply_type(t, tt)
            elif k == "day":
                d = _day(v)
                t.day = d
                if d and t.state in (BACKLOG, CARRY):
                    t.state = PLANNED
                    t.kind = "task"
                if d is None and t.state in (PLANNED, CARRY):
                    t.state, t.until_day = BACKLOG, None
            elif k == "until_day":
                u = _day(v)
                if u and t.day and u < t.day:
                    raise ServiceError("Окончание раньше начала")
                t.until_day = u
    return t


def plan_task(db: Session, who: Who, task_id: int, day, part: str | None = None, time: str | None = None) -> Task:
    t = get_task(db, task_id)
    d = _day(day)
    if d is None:
        raise ServiceError("Нужна дата")
    if t.state == DONE:
        raise ServiceError("Задача уже выполнена")
    if d < today(db):
        raise ServiceError("Прошлый день — только просмотр: выберите сегодня или позже")
    with _act(db, who, "tasks.plan", f"Запланировал «{t.title}» на {d:%d.%m}"):
        span = (t.until_day - t.day).days if (t.until_day and t.day) else None
        t.kind, t.state, t.day = "task", PLANNED, d
        t.until_day = d + timedelta(days=span) if span else None
        if part is not None:
            t.part = _part(part)
        if time is not None:
            t.time = _time(time)
    return t


def move_to_backlog(db: Session, who: Who, task_id: int) -> Task:
    t = get_task(db, task_id)
    with _act(db, who, "tasks.backlog", f"Вернул «{t.title}» в беклог"):
        t.state, t.day, t.until_day, t.time = BACKLOG, None, None, None
        t.wait_since, t.wait_for = None, None
    return t


def archive_task(db: Session, who: Who, task_id: int) -> Task:
    t = get_task(db, task_id)
    with _act(db, who, "tasks.archive", f"Убрал «{t.title}» в архив"):
        t.state = ARCHIVED
    return t


# ---------------- повтор и «Жду ответа» ----------------

def _rule(rule, at: date) -> dict | None:
    try:
        return R.clean(rule, at)
    except ValueError as e:
        raise ServiceError(str(e)) from None


def _rule_day(db: Session, rule) -> date:
    d = today(db)
    _rule(rule, d)  # правило с ошибкой — отказ словами, а не сбой ниже
    return R.first_day({**rule, "days": [int(x) for x in rule.get("days") or []]}, d)


def set_repeat(db: Session, who: Who, task_id: int, repeat: dict | None) -> Task:
    """Повторять задачу или перестать (None). Расписание считается от её дня; без даты — встаёт на ближайший подходящий."""
    t = get_task(db, task_id)
    if t.kind == "idea":
        raise ServiceError("Повторять можно задачу, а не идею")
    if t.state in (DONE, ARCHIVED):
        raise ServiceError("Задача закрыта: повтор задают у открытой")
    off = not repeat or repeat.get("every") in (None, "", "none")
    if off and not t.repeat:
        return t
    if not off:
        from .registries import payment_of

        if payment_of(db, t.id) is not None:
            raise ServiceError("Повтор этой задачи — в самом платеже: «Оплаты», поле с датой")
    d = t.day or (None if off else _rule_day(db, repeat))
    rule = None if off else _rule(repeat, d)
    if rule and (gone := R.passed(rule, today(db))):
        rule["at"] = gone[-1].isoformat()  # задача со старой датой: прошедшие разы — ещё не пропуски
    with _act(db, who, "tasks.repeat", f"Повтор «{t.title}»: {R.text(rule)}" if rule else f"Убрал повтор у «{t.title}»"):
        t.repeat, t.missed = rule, None
        if rule and t.day is None:
            t.day, t.state = d, PLANNED
    return t


def skip_repeat(db: Session, who: Who, task_id: int) -> Task:
    """Пропустить этот раз: задача встаёт на следующий, чек-лист — снова пустой."""
    t = get_task(db, task_id)
    if not t.repeat or t.state in (DONE, ARCHIVED):
        raise ServiceError("У задачи нет повтора")
    d = R.after(t.repeat, today(db))
    with _act(db, who, "tasks.skip", f"Пропустил раз у «{t.title}», следующий — {d:%d.%m}"):
        _put_on(t, d)
        t.missed, t.wait_since, t.wait_for = None, None, None
        for i in t.checklist:
            i.done, i.done_note = False, None
    return t


def _put_on(t: Task, d: date) -> None:
    """Задача с повтором встаёт на другой свой раз."""
    span = (t.until_day - t.day).days if (t.until_day and t.day) else None
    t.state, t.day, t.until_day = PLANNED, d, d + timedelta(days=span) if span else None
    t.repeat = {**t.repeat, "at": d.isoformat()}
    t.carried_from, t.carry_count = None, 0


def _next_time(db: Session, t: Task) -> Task:
    """Следующий раз повтора: та же задача с чистым чек-листом. Комментарии, связи и цепочка остаются у сделанной."""
    d = R.after(t.repeat, today(db))
    span = (t.until_day - t.day).days if (t.until_day and t.day) else None
    n = Task(title=t.title, kind="task", state=PLANNED, day=d, until_day=d + timedelta(days=span) if span else None,
             part=t.part, time=t.time, estimate_min=t.estimate_min, type_id=t.type_id, tag=t.tag, hint=t.hint, sort=t.sort,
             repeat={**t.repeat, "at": d.isoformat()}, prev_id=t.id)
    db.add(n)
    db.flush()
    new: dict[int, int] = {}
    for i in sorted(t.checklist, key=lambda x: (x.parent_id is not None, x.pos, x.id)):
        c = ChecklistItem(task_id=n.id, parent_id=new.get(i.parent_id), pos=i.pos, text=i.text, estimate_min=i.estimate_min,
                          hermes_can=i.hermes_can)
        db.add(c)
        db.flush()
        new[i.id] = c.id
    for a in db.scalars(select(ArticleLink).where(ArticleLink.target == "task", ArticleLink.target_id == t.id)):
        db.add(ArticleLink(article_id=a.article_id, target="task", target_id=n.id))
    db.flush()
    db.refresh(n)
    return n


def next_of(db: Session, t: Task) -> Task | None:
    """Открытый следующий раз, который появился от «Готово» у этой задачи."""
    return db.scalar(select(Task).where(Task.prev_id == t.id, Task.state.in_((BACKLOG, PLANNED, CARRY))).limit(1))


def wait_answer(db: Session, who: Who, task_id: int, until, name: str | None = None) -> Task:
    """«Жду ответа»: до дня until задачи нет ни в плане, ни в «Переносах», в этот день она сама в «Моём дне»."""
    t = get_task(db, task_id)
    d, now = _day(until), today(db)
    if t.kind == "idea" or t.state in (DONE, ARCHIVED):
        raise ServiceError("Ждать ответа можно по открытой задаче")
    if d is None or d <= now:
        raise ServiceError("Когда вернуть в план: завтра или позже")
    name = " ".join((name or "").split())[:120] or None
    with _act(db, who, "tasks.wait", f"Жду ответа: «{t.title}»" + (f" — {name}" if name else ""), f"вернётся {d:%d.%m}"):
        t.wait_since, t.wait_for = t.wait_since or now, name
        t.state, t.day, t.until_day, t.time = PLANNED, d, None, None
    return t


def answered(db: Session, who: Who, task_id: int) -> Task:
    """Ответ получен: задача снова в работе, сегодня."""
    t = get_task(db, task_id)
    if t.wait_since is None or t.state in (DONE, ARCHIVED):
        raise ServiceError("Задача не ждёт ответа")
    with _act(db, who, "tasks.answered", f"Ответ получен: «{t.title}»"):
        t.wait_since, t.wait_for = None, None
        t.state, t.day = PLANNED, today(db)
    return t


def waiting_answer(db: Session) -> list[Task]:
    return list(db.scalars(select(Task).where(Task.wait_since.is_not(None), Task.state.in_((PLANNED, CARRY)))
                           .order_by(Task.day, Task.id)))


def complete_task(db: Session, who: Who, task_id: int, force: bool = False) -> tuple[Task, list[Task]]:
    """Отметить выполненной. Жёсткая связь не даёт закрыть задачу раньше блокирующей. Возвращает задачи,
    которые от этого перестали ждать. У задачи с повтором той же группой журнала появляется следующий раз."""
    t = get_task(db, task_id)
    if t.state == DONE:
        return t, []
    waits = waiting_for(db, t.id)
    if waits and not force:
        raise Blocked(f"Ждёт: «{waits[0].title}»", waiting=[w.id for w in waits])
    again = t.repeat is not None and t.state != ARCHIVED
    with _act(db, who, "tasks.complete", f"Отметил «{t.title}» готовой"):
        t.state, t.done_at = DONE, utcnow() + clock.shift()  # сдвиг бывает только в проверках
        if t.day is None or (t.day > today(db) and (again or t.wait_since)):
            t.day, t.until_day = today(db), None  # сделана раньше срока — в итогах того дня, когда сделана
        if t.type is not None and not t.hint:
            t.hint_version = t.type.hint_version
        from .registries import on_task_done  # задача «Оплатить …» → «Оплачено» у записи той же группой

        on_task_done(db, t)
        if again:
            _next_time(db, t)
    freed = [b for l, b in blocks_of(db, t.id) if l.hard and b.state != DONE and not waiting_for(db, b.id)]
    from .notices import on_freed  # здесь, а не наверху: notices сам зовёт services

    on_freed(db, t, freed)
    return t, freed


def reopen_task(db: Session, who: Who, task_id: int) -> Task:
    t = get_task(db, task_id)
    nxt = next_of(db, t) if t.repeat else None
    with _act(db, who, "tasks.reopen", f"Вернул «{t.title}» в работу"):
        if nxt is not None:
            # следующий раз ещё не трогали — он уходит, повтор снова у этой; трогали — эта остаётся разовой
            touched = db.scalar(select(func.count(func.distinct(Change.group_id))).where(Change.task_id == nxt.id)) or 0
            if touched <= 1:
                delete_task(db, who, nxt.id)
                if t.repeat["at"] > today(db).isoformat():
                    t.day = date.fromisoformat(t.repeat["at"])  # закрыли раньше срока и передумали
            else:
                t.repeat = None
        t.state = PLANNED if t.day else BACKLOG
        t.done_at, t.hint_version = None, None
    return t


def delete_task(db: Session, who: Who, task_id: int) -> None:
    t = get_task(db, task_id)
    with _act(db, who, "tasks.delete", f"Удалил «{t.title}»"):
        for l in db.scalars(select(Link).where(or_(Link.blocker_id == t.id, Link.blocked_id == t.id))):
            db.delete(l)
        # каждая строка удаляется явно и по порядку, чтобы история знала о ней и откат вернул всё
        items = list(t.checklist)
        comments = list(t.comments)
        for i in items:
            if i.parent_id is not None:
                db.delete(i)
        db.flush()
        for i in items:
            if i.parent_id is None:
                db.delete(i)
        for c in comments:
            db.delete(c)
        from .kb import drop_links_of

        drop_links_of(db, "task", t.id)
        db.flush()
        db.expire(t, ["checklist", "comments"])
        db.delete(t)


def reorder(db: Session, who: Who, task_ids: list[int]) -> None:
    with _act(db, who, "tasks.reorder", "Изменил порядок задач"):
        for k, tid in enumerate(task_ids):
            get_task(db, tid).sort = float(k)


def list_tasks(db: Session, state: str | None = None, kind: str | None = None, q: str | None = None,
               chain_id: int | None = None, limit: int = 200) -> list[Task]:
    st = select(Task)
    if state:
        st = st.where(Task.state == state)
    if kind:
        st = st.where(Task.kind == kind)
    if chain_id:
        st = st.where(Task.chain_id == chain_id)
    if q:
        st = st.where(Task.title.ilike(f"%{q.strip()}%"))
    st = st.order_by(Task.created_at.desc(), Task.id.desc()).limit(limit)
    return list(db.scalars(st))


def briefs(db: Session, tasks: list[Task]) -> list[dict]:
    w = _waiting_map(db, [t.id for t in tasks])
    return [task_brief(db, t, w.get(t.id)) for t in tasks]


# ---------------- день и переносы ----------------

PART_ORDER = {"morning": 0, "day": 1, "evening": 2, None: 3}


def _on_day(d: date):
    return or_(Task.day == d, (Task.day <= d) & (Task.until_day >= d))


def day_plan(db: Session, d: date | None = None) -> dict:
    d = d or today(db)
    is_today = d == today(db)
    tasks = list(db.scalars(
        select(Task).where(Task.kind == "task", Task.state.in_((PLANNED, DONE)), _on_day(d))
    ))
    tasks.sort(key=lambda t: (PART_ORDER.get(t.part, 3), t.time or "99", t.sort, t.id))
    items = briefs(db, tasks)
    # переносы и «Сейчас» — только на сегодня; другой день — просто план (1.8.1)
    carry = list(db.scalars(select(Task).where(Task.state == CARRY).order_by(Task.carried_from, Task.id))) if is_today else []
    now = next((i for i in items if i["state"] == PLANNED and not any(w["hard"] for w in i["waiting"])), None) if is_today else None
    counts = {"all": len(items), "morning": 0, "day": 0, "evening": 0, "waiting": 0, "done": 0}
    for i in items:
        if i["part"] in PARTS:
            counts[i["part"]] += 1
        if i["state"] == DONE:
            counts["done"] += 1
        elif any(w["hard"] for w in i["waiting"]):
            counts["waiting"] += 1
    return {"day": d.isoformat(), "today": today(db).isoformat(), "items": items, "now_id": now["id"] if now else None,
            "counts": counts, "carry": briefs(db, carry), "parts": get_settings(db)["parts"]}


def _roll_repeats(db: Session, d: date) -> None:
    """Повтор не сделан, а наступил следующий раз: остаётся та же задача, на новом дне и с отметкой «пропущено N раз».
    Последний раз тоже прошёл (служба не работала) — дальше обычный перенос."""
    def missed(t: Task) -> list[date]:
        return [x for x in R.passed(t.repeat, d) if t.day is None or x > t.day]

    late = [t for t in db.scalars(select(Task).where(
        Task.repeat.is_not(None), or_(Task.state == CARRY, (Task.state == PLANNED) & (Task.day < d) & (
            Task.until_day.is_(None) | (Task.until_day < d)))).order_by(Task.id))
        if t.repeat and missed(t)]
    if not late:
        return
    summary = f"Повтор «{late[0].title}» пропущен" if len(late) == 1 else f"Пропущены повторы: {len(late)}"
    with _act(db, SYSTEM, "tasks.missed", summary, "наступил следующий раз"):
        for t in late:
            days = missed(t)
            t.missed = (t.missed or 0) + len(days)
            _put_on(t, days[-1])


def run_carry(db: Session, d: date | None = None) -> int:
    """Всё запланированное до сегодняшнего дня и не закрытое уходит в «Переносы»."""
    d = d or today(db)
    _roll_repeats(db, d)
    stale = list(db.scalars(select(Task).where(
        Task.state == PLANNED, Task.kind == "task", Task.day < d, or_(Task.until_day.is_(None), Task.until_day < d)
    ).order_by(Task.id)))
    if not stale:
        return 0
    summary = f"Перенёс «{stale[0].title}» в «Переносы»" if len(stale) == 1 else f"Перенёс {len(stale)} задач в «Переносы»"
    with _act(db, SYSTEM, "tasks.carry", summary, "не закрыты к 00:00"):
        for t in stale:
            t.state, t.carried_from = CARRY, (t.until_day or t.day)
            t.carry_count = (t.carry_count or 0) + 1
    return len(stale)


def resolve_all_carry(db: Session, who: Who, to: str) -> int:
    ts = list(db.scalars(select(Task).where(Task.state == CARRY)))
    if not ts:
        return 0
    d = today(db)
    label = "на сегодня" if to == "today" else "в беклог"
    with _act(db, who, "carry.resolve_all", f"Разобрал переносы: все {label}", f"{len(ts)} задач"):
        for t in ts:
            if to == "today":
                span = (t.until_day - t.day).days if (t.until_day and t.day) else None
                t.state, t.day = PLANNED, d
                t.until_day = d + timedelta(days=span) if span else None
            elif to == "backlog":
                t.state, t.day, t.until_day, t.time = BACKLOG, None, None, None
                t.wait_since, t.wait_for = None, None
            else:
                raise ServiceError("Куда: today или backlog")
    return len(ts)


# ---------------- связи ----------------

def _reaches(db: Session, start: int, target: int) -> bool:
    seen, stack = set(), [start]
    while stack:
        cur = stack.pop()
        if cur == target:
            return True
        if cur in seen:
            continue
        seen.add(cur)
        stack.extend(db.scalars(select(Link.blocked_id).where(Link.blocker_id == cur)))
    return False


def link_tasks(db: Session, who: Who, blocker_id: int, blocked_id: int, hard: bool = True) -> Link:
    a, b = get_task(db, blocker_id), get_task(db, blocked_id)
    if a.id == b.id:
        raise ServiceError("Задача не может ждать саму себя")
    old = db.scalar(select(Link).where(Link.blocker_id == a.id, Link.blocked_id == b.id))
    if old is not None:
        if old.hard != hard:
            with _act(db, who, "links.update", f"Изменил связь «{a.title}» → «{b.title}»"):
                old.hard = hard
        return old
    if _reaches(db, b.id, a.id):
        raise ServiceError("Получится круг: задачи будут ждать друг друга")
    with _act(db, who, "links.create", f"Связал: «{a.title}» блокирует «{b.title}»"):
        l = Link(blocker_id=a.id, blocked_id=b.id, hard=hard)
        db.add(l)
    return l


def unlink(db: Session, who: Who, link_id: int) -> None:
    l = _get(db, Link, link_id, "Связь")
    a, b = db.get(Task, l.blocker_id), db.get(Task, l.blocked_id)
    with _act(db, who, "links.delete", f"Снял связь «{a.title}» → «{b.title}»"):
        db.delete(l)


# ---------------- чек-лист и комментарии ----------------

def add_item(db: Session, who: Who, task_id: int, text: str, parent_id: int | None = None,
             estimate_min: int | None = None, assignee: str = "me") -> ChecklistItem:
    t = get_task(db, task_id)
    text = (text or "").strip()
    if not text:
        raise ServiceError("Пустой пункт")
    if parent_id is not None:
        p = _get(db, ChecklistItem, parent_id, "Пункт")
        if p.task_id != t.id:
            raise ServiceError("Пункт из другой задачи")
        if p.parent_id is not None:
            raise ServiceError("Подпункты — только один уровень")
    if assignee not in ("me", "hermes"):
        raise ServiceError("Исполнитель: me или hermes")
    pos = (db.scalar(select(func.max(ChecklistItem.pos)).where(
        ChecklistItem.task_id == t.id,
        ChecklistItem.parent_id.is_(None) if parent_id is None else ChecklistItem.parent_id == parent_id,
    )) or 0) + 1
    what = "подпункт" if parent_id else "пункт"
    with _act(db, who, "checklist.add", f"Добавил {what} «{text[:60]}» в «{t.title}»"):
        it = ChecklistItem(task_id=t.id, parent_id=parent_id, pos=pos, text=text[:500], estimate_min=estimate_min,
                           assignee=assignee)
        db.add(it)
        if parent_id is not None:
            p = db.get(ChecklistItem, parent_id)
            if p.done:
                p.done = False
    return it


def _sync_parent(db: Session, parent_id: int | None) -> None:
    if parent_id is None:
        return
    p = db.get(ChecklistItem, parent_id)
    kids = list(db.scalars(select(ChecklistItem).where(ChecklistItem.parent_id == parent_id)))
    if kids:
        p.done = all(k.done for k in kids)


def check_item(db: Session, who: Who, item_id: int, done: bool = True) -> ChecklistItem:
    it = _get(db, ChecklistItem, item_id, "Пункт")
    verb = "Отметил" if done else "Снял отметку:"
    with _act(db, who, "checklist.check", f"{verb} «{it.text[:60]}»"):
        it.done = done
        if it.parent_id is None and done:
            for k in db.scalars(select(ChecklistItem).where(ChecklistItem.parent_id == it.id)):
                k.done = True
        db.flush()
        _sync_parent(db, it.parent_id)
    return it


def update_item(db: Session, who: Who, item_id: int, **fields) -> ChecklistItem:
    it = _get(db, ChecklistItem, item_id, "Пункт")
    allowed = {"text", "estimate_min", "assignee", "hermes_can", "pos", "done_note"}
    bad = set(fields) - allowed
    if bad:
        raise ServiceError(f"Нельзя менять: {', '.join(sorted(bad))}")
    if "assignee" in fields and fields["assignee"] not in ("me", "hermes"):
        raise ServiceError("Исполнитель: me или hermes")
    tool = "checklist.done_note" if set(fields) == {"done_note"} else "checklist.update"
    summary = f"Записал «Что сделано» к «{it.text[:60]}»" if tool == "checklist.done_note" else f"Изменил пункт «{it.text[:60]}»"
    if fields.get("assignee") == "hermes":
        summary = f"Отдал Гермесу «{it.text[:60]}»"
    with _act(db, who, tool, summary):
        for k, v in fields.items():
            if k == "text":
                v = (v or "").strip()
                if not v:
                    raise ServiceError("Пустой пункт")
                v = v[:500]
            if k == "done_note":
                v = (v or "").strip() or None
            setattr(it, k, v)
    return it


def delete_item(db: Session, who: Who, item_id: int) -> None:
    it = _get(db, ChecklistItem, item_id, "Пункт")
    with _act(db, who, "checklist.delete", f"Удалил пункт «{it.text[:60]}»"):
        for k in db.scalars(select(ChecklistItem).where(ChecklistItem.parent_id == it.id)):
            db.delete(k)
        db.flush()
        parent = it.parent_id
        db.delete(it)
        db.flush()
        _sync_parent(db, parent)


def add_comment(db: Session, who: Who, task_id: int, text: str) -> Comment:
    t = get_task(db, task_id)
    text = (text or "").strip()
    if not text:
        raise ServiceError("Пустой комментарий")
    with _act(db, who, "comments.add", f"Написал комментарий к «{t.title}»"):
        c = Comment(task_id=t.id, author=who.actor if who.actor in ("me", "hermes") else "me", text=text)
        db.add(c)
    return c


def delete_comment(db: Session, who: Who, comment_id: int) -> None:
    c = _get(db, Comment, comment_id, "Комментарий")
    with _act(db, who, "comments.delete", "Удалил комментарий"):
        db.delete(c)


# ---------------- типы задач ----------------

def _clean_checklist(items) -> list[dict]:
    out = []
    for it in items or []:
        text = (it.get("text") or "").strip()
        if text:
            out.append({"text": text[:500], "estimate_min": it.get("estimate_min") or None,
                        "hermes_can": bool(it.get("hermes_can"))})
    return out


def type_dict(db: Session, tt: TaskType) -> dict:
    steps = db.execute(
        select(ChainTemplate.id, ChainTemplate.name, TemplateStep.pos).join(TemplateStep.template)
        .where(TemplateStep.type_id == tt.id).order_by(ChainTemplate.name)
    ).all()
    single = db.scalar(select(func.count()).select_from(Task).where(Task.type_id == tt.id, Task.chain_id.is_(None))) or 0
    return {
        "id": tt.id, "name": tt.name, "default_title": tt.default_title, "hint": tt.hint, "hint_version": tt.hint_version,
        "checklist": tt.checklist or [], "estimate_min": tt.estimate_min, "part": tt.part, "updated_at": _dt(tt.updated_at),
        "used_in": [{"template_id": i, "template": n, "step": p} for i, n, p in steps], "single_tasks": single,
        "article": _article_ref(db, tt.article_id),
    }


def _article_ref(db: Session, aid: int | None) -> dict | None:
    from .models import Article

    a = db.get(Article, aid) if aid else None
    return {"id": a.id, "title": a.title} if a else None


def _article_id(db: Session, aid) -> int | None:
    from .models import Article

    if aid in (None, ""):
        return None
    return _get(db, Article, int(aid), "Статья").id


def create_type(db: Session, who: Who, name: str, default_title: str = "", hint: str = "", checklist=None,
                estimate_min: int | None = None, part: str | None = None) -> TaskType:
    with _act(db, who, "types.create", f"Создал тип задачи «{_title(name)}»"):
        tt = TaskType(name=_title(name)[:200], default_title=(default_title or "").strip()[:300], hint=hint or "",
                      checklist=_clean_checklist(checklist), estimate_min=estimate_min, part=_part(part))
        db.add(tt)
    return tt


def update_type(db: Session, who: Who, type_id: int, **fields) -> TaskType:
    tt = _get(db, TaskType, type_id, "Тип задачи")
    allowed = {"name", "default_title", "hint", "checklist", "estimate_min", "part", "article_id"}
    bad = set(fields) - allowed
    if bad:
        raise ServiceError(f"Нельзя менять: {', '.join(sorted(bad))}")
    with _act(db, who, "types.update", f"Изменил тип «{tt.name}»", ", ".join(sorted(fields))):
        for k, v in fields.items():
            if k == "name":
                tt.name = _title(v)[:200]
            elif k == "default_title":
                tt.default_title = (v or "").strip()[:300]
            elif k == "hint":
                v = v or ""
                if v != tt.hint:
                    if tt.hint:
                        db.add(HintVersion(type_id=tt.id, version=tt.hint_version, text=tt.hint))
                    tt.hint, tt.hint_version = v, tt.hint_version + (1 if tt.hint else 0)
            elif k == "checklist":
                tt.checklist = _clean_checklist(v)
            elif k == "estimate_min":
                tt.estimate_min = int(v) if v not in (None, "") else None
            elif k == "part":
                tt.part = _part(v)
            elif k == "article_id":
                tt.article_id = _article_id(db, v)
        tt.updated_at = utcnow()
    return tt


def hint_versions(db: Session, type_id: int) -> list[dict]:
    tt = _get(db, TaskType, type_id, "Тип задачи")
    old = db.scalars(select(HintVersion).where(HintVersion.type_id == tt.id).order_by(HintVersion.version.desc()))
    out = [{"version": tt.hint_version, "text": tt.hint, "at": _dt(tt.updated_at), "current": True}]
    out += [{"version": h.version, "text": h.text, "at": _dt(h.at), "current": False} for h in old]
    return out


def delete_type(db: Session, who: Who, type_id: int) -> None:
    tt = _get(db, TaskType, type_id, "Тип задачи")
    with _act(db, who, "types.delete", f"Удалил тип «{tt.name}»"):
        for t in db.scalars(select(Task).where(Task.type_id == tt.id)):
            t.type_id = None
        for s in db.scalars(select(TemplateStep).where(TemplateStep.type_id == tt.id)):
            s.type_id = None
        for h in db.scalars(select(HintVersion).where(HintVersion.type_id == tt.id)):
            db.delete(h)
        db.flush()
        db.delete(tt)


# ---------------- шаблоны цепочек ----------------

STEP_FIELDS = ("type_id", "title", "short", "day_offset", "duration_days", "part", "link_hard", "article_id")


def _make_steps(db: Session, tpl: ChainTemplate, steps: list[dict]) -> None:
    if not steps:
        raise ServiceError("В шаблоне нужен хотя бы один шаг")
    for k, s in enumerate(steps):
        tid = s.get("type_id")
        if tid:
            _get(db, TaskType, tid, "Тип задачи")
        title = (s.get("title") or "").strip()
        if not title and not tid:
            raise ServiceError(f"Шаг {k + 1}: нужно название или тип")
        dur = int(s.get("duration_days") or 1)
        if dur < 1:
            raise ServiceError(f"Шаг {k + 1}: длительность от 1 дня")
        tpl.steps.append(TemplateStep(
            pos=k + 1, type_id=tid or None, title=title[:300], short=(s.get("short") or "").strip()[:40],
            day_offset=int(s.get("day_offset") or 0), duration_days=dur, part=_part(s.get("part")),
            link_hard=bool(s.get("link_hard", True)), article_id=_article_id(db, s.get("article_id")),
        ))


def template_dict(db: Session, tpl: ChainTemplate) -> dict:
    runs = db.scalar(select(func.count()).select_from(Chain).where(Chain.template_id == tpl.id)) or 0
    steps = []
    for s in tpl.steps:
        tt = s.type
        steps.append({
            "id": s.id, "pos": s.pos, "type_id": s.type_id, "type": tt.name if tt else None,
            "title": s.title or (tt.default_title if tt else "") or (tt.name if tt else ""), "short": s.short,
            "day_offset": s.day_offset, "duration_days": s.duration_days, "part": s.part or (tt.part if tt else None),
            "link_hard": s.link_hard, "estimate_min": tt.estimate_min if tt else None,
            "has_hint": bool(tt and tt.hint), "checklist_len": len(tt.checklist or []) if tt else 0,
            "article_id": s.article_id, "article": _article_ref(db, s.article_id),
        })
    return {"id": tpl.id, "name": tpl.name, "description": tpl.description, "runs": runs, "steps": steps}


def create_template(db: Session, who: Who, name: str, description: str = "", steps: list[dict] | None = None) -> ChainTemplate:
    with _act(db, who, "templates.create", f"Создал шаблон «{_title(name)}»"):
        tpl = ChainTemplate(name=_title(name)[:200], description=description or "")
        db.add(tpl)
        _make_steps(db, tpl, steps or [])
    return tpl


def _drop_steps(db: Session, tpl: ChainTemplate) -> None:
    """Удалить шаги по одному разу: останься они в tpl.steps, их удалило бы ещё раз вместе с шаблоном, и в журнал они
    попали бы дважды."""
    for s in list(tpl.steps):
        db.delete(s)
    db.flush()
    db.expire(tpl, ["steps"])


def update_template(db: Session, who: Who, template_id: int, name: str | None = None, description: str | None = None,
                    steps: list[dict] | None = None) -> ChainTemplate:
    tpl = _get(db, ChainTemplate, template_id, "Шаблон")
    with _act(db, who, "templates.update", f"Изменил шаблон «{tpl.name}»"):
        if name is not None:
            tpl.name = _title(name)[:200]
        if description is not None:
            tpl.description = description
        if steps is not None:
            _drop_steps(db, tpl)
            _make_steps(db, tpl, steps)
    return tpl


def delete_template(db: Session, who: Who, template_id: int) -> None:
    tpl = _get(db, ChainTemplate, template_id, "Шаблон")
    with _act(db, who, "templates.delete", f"Удалил шаблон «{tpl.name}»"):
        for c in db.scalars(select(Chain).where(Chain.template_id == tpl.id)):
            c.template_id = None
        _drop_steps(db, tpl)
        db.delete(tpl)


def preview_template(db: Session, template_id: int, start, n=None) -> list[dict]:
    tpl = _get(db, ChainTemplate, template_id, "Шаблон")
    d0 = _day(start)
    if d0 is None:
        raise ServiceError("Нужен первый день")
    out = []
    for s in tpl.steps:
        tt = s.type
        title = s.title or (tt.default_title if tt else "") or (tt.name if tt else "")
        day = d0 + timedelta(days=s.day_offset)
        out.append({"pos": s.pos, "title": subst(title, n), "short": s.short, "day": day.isoformat(),
                    "until_day": (day + timedelta(days=s.duration_days - 1)).isoformat() if s.duration_days > 1 else None,
                    "part": s.part or (tt.part if tt else None)})
    return out


def _lead_to(ms: Milestone, tpl: ChainTemplate, chain: Chain) -> None:
    """Запущенная цепочка ведёт к вехе: встаёт на место «ещё не запущенного» шаблона (сначала — с тем же названием),
    а если его в вехе нет — добавляется к привязкам."""
    links = [dict(x) for x in ms.links or []]
    same = [i for i, x in enumerate(links) if x.get("type") == "template" and x.get("id") == tpl.id]
    at = next((i for i in same if links[i].get("label") == chain.name), same[0] if same else len(links))
    links[at:at + 1] = [{"type": "chain", "id": chain.id}]
    ms.links = links


def run_template(db: Session, who: Who, template_id: int, start, name: str, n=None, milestone_id=None) -> Chain:
    """Запуск шаблона на дату: цепочка, задача на каждый шаг (тип, подсказка, чек-лист), связи «блокирует».
    milestone_id — веха цели, к которой ведёт цепочка: привязка в том же действии, «Откатить» снимает и её."""
    tpl = _get(db, ChainTemplate, template_id, "Шаблон")
    ms = _get(db, Milestone, milestone_id, "Веха") if milestone_id else None
    name = _title(name)[:200]
    plan = preview_template(db, template_id, start, n)
    with _act(db, who, "templates.run", f"Запустил шаблон «{tpl.name}» как {name}",
              f"{len(plan)} задач со связями «блокирует», с {_day(start):%d.%m}" + (f", к вехе «{ms.name}»" if ms else "")):
        ch = Chain(name=name, template_id=tpl.id, params={"N": n} if n not in (None, "") else {})
        db.add(ch)
        db.flush()
        if ms is not None:
            _lead_to(ms, tpl, ch)
        prev: tuple[Task, TemplateStep] | None = None
        for s, p in zip(tpl.steps, plan):
            t = Task(title=p["title"][:300], state=PLANNED, day=date.fromisoformat(p["day"]),
                     until_day=date.fromisoformat(p["until_day"]) if p["until_day"] else None, part=p["part"],
                     type_id=s.type_id, chain_id=ch.id, chain_pos=s.pos, step_label=s.short or None)
            db.add(t)
            if s.type is not None:
                t.type = s.type
                _apply_type(t, s.type, n)
                if s.duration_days > 1 and t.estimate_min:
                    t.estimate_min *= s.duration_days  # у типа оценка на день, у задачи — на всё время (hours.py)
            db.flush()
            if prev is not None:
                db.add(Link(blocker_id=prev[0].id, blocked_id=t.id, hard=prev[1].link_hard))
            prev = (t, s)
    return ch


# ---------------- цепочки ----------------

def chain_steps(db: Session, ch: Chain) -> list[dict]:
    tasks = sorted(ch.tasks, key=lambda t: (t.chain_pos or 0, t.id))
    w = _waiting_map(db, [t.id for t in tasks])
    # «ждёт» — только шаг, который ждёт текущий (начатый) шаг; дальние шаги — «по плану»
    out, current_ids = [], set()
    for k, t in enumerate(tasks):
        waits = [x for x in w.get(t.id, []) if x["hard"]]
        if t.state == DONE:
            status = "done"
        elif waits:
            status = "waiting" if any(x["id"] in current_ids for x in waits) else "later"
        elif not current_ids and t.state in (PLANNED, CARRY):
            status = "current"
            current_ids.add(t.id)
        else:
            status = t.state
        out.append({"id": t.id, "pos": k + 1, "title": t.title, "label": t.step_label or t.title, "state": t.state,
                    "status": status, "day": jsonable(t.day), "until_day": jsonable(t.until_day), "part": t.part, "time": t.time,
                    "done_at": _dt(t.done_at) if t.state == DONE else None,
                    "checklist": checklist_summary(t.checklist), "waiting": waits})
    return out


def chain_dict(db: Session, ch: Chain, with_steps: bool = True) -> dict:
    steps = chain_steps(db, ch)
    done = sum(s["status"] == "done" for s in steps)
    cur = next((s for s in steps if s["status"] in ("current", "waiting")), None)
    tpl = db.get(ChainTemplate, ch.template_id) if ch.template_id else None
    d = {"id": ch.id, "name": ch.name, "template": {"id": tpl.id, "name": tpl.name} if tpl else None,
         "params": ch.params or {}, "archived": ch.archived, "created_at": _dt(ch.created_at), "done": done,
         "total": len(steps), "current": cur["label"] if cur else None,
         "carry_total": sum(t.carry_count or 0 for t in ch.tasks)}
    if with_steps:
        d["steps"] = steps
    return d


def list_chains(db: Session, archived: bool = False) -> list[Chain]:
    return list(db.scalars(select(Chain).where(Chain.archived == archived).order_by(Chain.created_at.desc(), Chain.id.desc())))


def create_chain(db: Session, who: Who, name: str, task_ids: list[int], hard: bool = True) -> Chain:
    """Цепочка без шаблона: задачи по порядку, каждая блокирует следующую."""
    if len(task_ids) < 1:
        raise ServiceError("Нужна хотя бы одна задача")
    tasks = [get_task(db, i) for i in task_ids]
    with _act(db, who, "chains.create", f"Собрал цепочку «{_title(name)}»", f"{len(tasks)} задач"):
        ch = Chain(name=_title(name)[:200])
        db.add(ch)
        db.flush()
        for k, t in enumerate(tasks):
            t.chain_id, t.chain_pos = ch.id, k + 1
        for a, b in zip(tasks, tasks[1:]):
            link_tasks(db, who, a.id, b.id, hard)
    return ch


def add_to_chain(db: Session, who: Who, chain_id: int, task_id: int, hard: bool = True) -> Chain:
    ch = _get(db, Chain, chain_id, "Цепочка")
    t = get_task(db, task_id)
    last = max(ch.tasks, key=lambda x: x.chain_pos or 0, default=None)
    with _act(db, who, "chains.add", f"Добавил «{t.title}» в цепочку «{ch.name}»"):
        t.chain_id, t.chain_pos = ch.id, (last.chain_pos or 0) + 1 if last else 1
        if last is not None and last.id != t.id:
            link_tasks(db, who, last.id, t.id, hard)
    return ch


def rename_chain(db: Session, who: Who, chain_id: int, name: str) -> Chain:
    ch = _get(db, Chain, chain_id, "Цепочка")
    name = _title(name)[:200]
    if name != ch.name:
        with _act(db, who, "chains.rename", f"Переименовал цепочку «{ch.name}» в «{name}»"):
            ch.name = name
    return ch


def archive_chain(db: Session, who: Who, chain_id: int, archived: bool = True) -> Chain:
    ch = _get(db, Chain, chain_id, "Цепочка")
    verb = "Убрал в архив" if archived else "Вернул из архива"
    with _act(db, who, "chains.archive", f"{verb} цепочку «{ch.name}»"):
        ch.archived = archived
    return ch


# ---------------- журнал ----------------

def journal(db: Session, actor: str | None = None, source: str | None = None, task_id: int | None = None,
            days: int | None = None, limit: int = 100, since: datetime | None = None, until: datetime | None = None,
            sources: tuple[str, ...] | None = None) -> list[dict]:
    st = select(Change.group_id, func.max(Change.id).label("last")).group_by(Change.group_id)
    if since:
        st = st.where(Change.at >= since)
    if until:
        st = st.where(Change.at <= until)
    if sources:
        st = st.where(Change.source.in_(sources))
    if actor:
        st = st.where(Change.actor == actor)
    if source:
        st = st.where(Change.source == source)
    if task_id:
        st = st.where(Change.task_id == task_id)
    if days:
        st = st.where(Change.at >= utcnow() - timedelta(days=days))
    groups = db.execute(st.order_by(func.max(Change.id).desc()).limit(limit)).all()
    if not groups:
        return []
    ids = [g for g, _ in groups]
    rows = list(db.scalars(select(Change).where(Change.group_id.in_(ids)).order_by(Change.id)))
    by: dict[str, list[Change]] = {}
    for r in rows:
        by.setdefault(r.group_id, []).append(r)
    out = []
    for g in ids:
        cs = by[g]
        f = cs[0]
        out.append({
            "group_id": g, "at": _dt(f.at), "actor": f.actor, "source": f.source, "summary": f.summary,
            "detail": f.detail, "tool": f.tool, "count": len(cs),
            "task_ids": sorted({c.task_id for c in cs if c.task_id}), "undone_by": f.undone_by, "undo_of": f.undo_of,
            "changes": [{"entity": c.entity, "entity_id": c.entity_id, "op": c.op, "before": c.before, "after": c.after}
                        for c in cs],
        })
    return out


def journal_stats(db: Session) -> dict:
    tz = tzinfo(db)
    now_local = clock.now(tz)
    start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    start_utc = start_local.astimezone(timezone.utc).replace(tzinfo=None)
    today_n = db.scalar(select(func.count(func.distinct(Change.group_id))).where(Change.at >= start_utc)) or 0
    undone = db.scalar(select(func.count(func.distinct(Change.group_id))).where(
        Change.at >= start_utc, Change.undone_by.is_not(None))) or 0
    return {"today": today_n, "undone_today": undone}
