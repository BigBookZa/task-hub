"""«Запланированные» (1.8.1): задачи и платежи по дням за диапазон дат, блок «Впереди».

Задача попадает в каждый свой день (многодневная — в каждый от day до until_day). Платежи — из всех реестров с полем
«дата с напоминанием»: ближайшая дата и её повторы вперёд, оплаченные — по журналу «Оплачено» (дата, за которую
заплатили), просроченные — на своей дате.
"""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from . import services as S
from .models import DONE, PLANNED, Change, Record, Registry, Task

MAX_SPAN = 62  # дней в одном запросе: месяц с хвостами соседних недель и запасом


def _range(start, end) -> tuple[date, date]:
    a, b = S._day(start), S._day(end)
    if a is None or b is None:
        raise S.ServiceError("Нужны даты start и end")
    if b < a:
        raise S.ServiceError("Конец раньше начала")
    if (b - a).days > MAX_SPAN:
        raise S.ServiceError(f"Не больше {MAX_SPAN} дней за раз")
    return a, b


def _days(a: date, b: date):
    d = a
    while d <= b:
        yield d
        d += timedelta(days=1)


def tasks_by_day(db: Session, a: date, b: date) -> dict[str, list[dict]]:
    ts = list(db.scalars(select(Task).where(
        Task.kind == "task", Task.state.in_((PLANNED, DONE)), Task.day.is_not(None), Task.day <= b,
        or_(Task.day >= a, Task.until_day >= a))))
    ts.sort(key=lambda t: (S.PART_ORDER.get(t.part, 3), t.time or "99", t.sort, t.id))
    briefs = {x["id"]: x for x in S.briefs(db, ts)}
    out: dict[str, list[dict]] = {}
    for t in ts:
        last = t.until_day if t.until_day and t.until_day > t.day else t.day
        for d in _days(max(t.day, a), min(last, b)):
            out.setdefault(d.isoformat(), []).append(briefs[t.id])
    return out


def payments(db: Session, a: date, b: date) -> dict[str, list[dict]]:
    """Платежи по дням: {iso: [{registry_id, record_id, title, amount, paid, late, task_day, task_set}]}."""
    from . import registries as R

    today = S.today(db)
    out: dict[str, list[dict]] = {}
    paid_recs: dict[int, tuple] = {}
    for reg in db.scalars(select(Registry).order_by(Registry.pos, Registry.id)):
        fields = R.fields_of(db, reg.id)
        money, rem = R.pay_fields(fields)
        if rem is None:
            continue
        for rec in db.scalars(select(Record).where(Record.registry_id == reg.id).order_by(Record.id)):
            title = R.rec_title(fields, rec)
            amount = R.money_str((rec.data or {}).get(str(money.id))) if money else ""
            paid_recs[rec.id] = (reg.id, rem.id, money.id if money else None, title, amount)
            v = (rec.data or {}).get(str(rem.id))
            if not isinstance(v, dict) or not v.get("date"):
                continue
            d = date.fromisoformat(v["date"])
            remind = int(v.get("remind", R.default_remind(db, rem)) or 0)
            want_task = bool(v.get("task", True))
            first = True
            for _ in range(80):
                if d > b:
                    break
                if d >= a:
                    task_day = max(d - timedelta(days=remind), today) if want_task else None
                    task_set = first and (rec.meta or {}).get("pay_task_for") == v["date"]
                    out.setdefault(d.isoformat(), []).append({
                        "registry_id": reg.id, "record_id": rec.id, "title": title, "amount": amount, "paid": False,
                        "late": d < today, "task_day": task_day.isoformat() if task_day else None,
                        "task_set": bool(task_set)})
                nxt = R.next_date(d, v.get("repeat", "none"))
                if nxt is None:
                    break
                d, first = nxt, False
    if paid_recs:
        # оплаченные: «Оплачено» по кнопке, от Гермеса и через «Готово» у «Оплатить …»; дата — за которую платили
        rows = db.scalars(select(Change).where(
            Change.entity == "record", Change.op == "update", Change.undone_by.is_(None),
            or_(Change.tool.like("%mark_paid"), Change.tool.like("%complete%"))).order_by(Change.id))
        seen = set()
        for c in rows:
            try:
                rid = int(c.entity_id)
            except (TypeError, ValueError):
                continue
            if rid not in paid_recs:
                continue
            reg_id, rem_id, money_id, title, amount = paid_recs[rid]
            before = ((c.before or {}).get("data") or {}).get(str(rem_id)) or {}
            after = ((c.after or {}).get("data") or {}).get(str(rem_id)) or {}
            paid_for = before.get("date") if isinstance(before, dict) else None
            if not paid_for or paid_for == (after.get("date") if isinstance(after, dict) else None):
                continue
            if not (a.isoformat() <= paid_for <= b.isoformat()) or (rid, paid_for) in seen:
                continue
            seen.add((rid, paid_for))
            if c.tool and c.tool.endswith("mark_paid") and c.detail:
                amount = c.detail
            day = out.setdefault(paid_for, [])
            day[:] = [p for p in day if p["record_id"] != rid]  # оплачено — вместо «ждёт оплаты» на ту же дату
            day.append({"registry_id": reg_id, "record_id": rid, "title": title, "amount": amount, "paid": True,
                        "late": False, "task_day": None, "task_set": False})
    return out


def ahead(db: Session) -> dict:
    """«Впереди»: задачи с завтрашнего дня — завтра, до конца недели, до конца месяца, всего; ближайший платёж."""
    today = S.today(db)
    rows = list(db.scalars(select(Task.day).where(Task.kind == "task", Task.state == PLANNED, Task.day > today)))
    week_end = today + timedelta(days=6 - today.weekday())
    month_end = (date(today.year + (today.month == 12), today.month % 12 + 1, 1) - timedelta(days=1))
    nxt = None
    pays = payments(db, today, today + timedelta(days=MAX_SPAN))
    for iso in sorted(pays):
        p = next((x for x in pays[iso] if not x["paid"]), None)
        if p is not None:
            nxt = {"date": iso, **p}
            break
    return {
        "tomorrow": sum(1 for d in rows if d == today + timedelta(days=1)),
        "week": sum(1 for d in rows if d <= week_end), "week_end": week_end.isoformat(),
        "month": sum(1 for d in rows if d <= month_end), "month_end": month_end.isoformat(),
        "total": len(rows), "pay": nxt,
    }


def count_ahead(db: Session) -> int:
    from sqlalchemy import func

    return db.scalar(select(func.count()).select_from(Task).where(
        Task.kind == "task", Task.state == PLANNED, Task.day > S.today(db))) or 0


def calendar(db: Session, start, end) -> dict:
    a, b = _range(start, end)
    tasks = tasks_by_day(db, a, b)
    pays = payments(db, a, b)
    days = {}
    for d in _days(a, b):
        iso = d.isoformat()
        if iso in tasks or iso in pays:
            days[iso] = {"items": tasks.get(iso, []), "pay": pays.get(iso, [])}
    return {"today": S.today(db).isoformat(), "start": a.isoformat(), "end": b.isoformat(), "days": days,
            "ahead": ahead(db)}


def check_not_past(db: Session, day) -> None:
    """Прошлые дни — только просмотр: задачу на прошлый день не создать и не перенести (с экрана и от Гермеса)."""
    d = S._day(day)
    if d is not None and d < S.today(db):
        raise S.ServiceError("Прошлый день — только просмотр: выберите сегодня или позже")
