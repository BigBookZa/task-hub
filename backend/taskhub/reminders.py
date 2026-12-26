"""Напоминание ко времени: у задачи в плане стоит время — за N минут до него («Настройки → Напоминания», 0 — выключено)
в Telegram уходит «15:30 — Созвон с провайдером, 20 мин». Одно на задачу, день и время: перенесли — придёт новое."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import services as S
from .models import PLANNED, Task
from .notices import add, known, utc


def dur(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return f"{h} ч {m} мин" if h and m else f"{h} ч" if h else f"{m} мин"


def text(db: Session, t: Task) -> str:
    out = f"{t.time} — {t.title}" + (f", {dur(t.estimate_min)}" if t.estimate_min else "")
    wait = S.waiting_for(db, t.id)
    if wait:
        out += f"\nЖдёт «{wait[0].title}»" + (f" и ещё {len(wait) - 1}" if len(wait) > 1 else "")
    return out


def tick(db: Session) -> int:
    """Раз в полминуты: до начала осталось не больше N минут — напомнить. Начавшееся пропускаем: сервис мог не работать."""
    lead = S.get_settings(db)["remind_min"]
    if not lead:
        return 0
    tz = S.tzinfo(db)
    now = clock.now(tz)
    edge = now + timedelta(minutes=lead)
    n = 0
    for d in sorted({now.date(), edge.date()}):  # о деле в 00:05 напоминаем ещё накануне
        for t in db.scalars(select(Task).where(Task.kind == "task", Task.state == PLANNED, Task.time.is_not(None),
                                               S._on_day(d)).order_by(Task.time, Task.id)):
            start = datetime.combine(d, datetime.strptime(t.time, "%H:%M").time(), tzinfo=tz)
            key = f"reminder:{t.id}:{d}T{t.time}"
            if now < start <= edge and not known(db, key):
                add(db, "reminder", text(db, t), task_id=t.id, now=True, key=key, until=utc(start))
                n += 1
    return n
