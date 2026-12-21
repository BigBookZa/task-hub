"""Гермес пишет первым: сообщение уходит в Telegram через webhook Hermes без модели (deliver_only) и остаётся
в чате задачи. В тихие часы ждёт их конца. Отправляет планировщик раз в 30 секунд; неудачу пробует ещё 5 раз."""
from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import services as S
from .hermes_client import Hermes, HermesError
from .models import Notice, Task, utcnow

MAX_ATTEMPTS = 6


def _t(s: str) -> time:
    h, m = s.split(":")
    return time(int(h), int(m))


def due_time(db: Session, now_local: datetime | None = None) -> datetime:
    """Когда можно писать: сейчас или конец тихих часов. Возвращает UTC без пояса (как в базе)."""
    st = S.get_settings(db)
    tz = S.tzinfo(db)
    now_l = now_local or clock.now(tz)
    a, b = _t(st["quiet"][0]), _t(st["quiet"][1])
    cur = now_l.timetz().replace(tzinfo=None)
    quiet = (a <= cur or cur < b) if a > b else (a <= cur < b)
    if a == b or not quiet:
        out = now_l
    else:
        end = now_l.replace(hour=b.hour, minute=b.minute, second=0, microsecond=0)
        if end <= now_l:
            end += timedelta(days=1)
        out = end
    return (out - clock.shift()).astimezone(timezone.utc).replace(tzinfo=None)


def add(db: Session, kind: str, text: str, task_id: int | None = None, now: bool = False) -> Notice:
    n = Notice(kind=kind, text=text.strip()[:2000], task_id=task_id, due_at=utcnow() if now else due_time(db))
    db.add(n)
    db.flush()
    return n


def on_freed(db: Session, done: Task, freed: list[Task]) -> None:
    """Шаг выполнен — задачи, которые его ждали, можно начинать."""
    if not freed or not S.get_settings(db).get("notify_unblocked", True):
        return
    for b in freed:
        when = f" — в плане на {b.day.strftime('%d.%m')}" if b.day else ""
        add(db, "unblocked", f"Можно начинать «{b.title}»{when}: шаг «{done.title}» готов.", task_id=b.id)


def send(hermes: Hermes, n: Notice) -> None:
    try:
        hermes.notify(n.text)
        n.sent_at, n.error = utcnow(), None
    except HermesError as e:
        n.attempts += 1
        n.error = e.message[:300]


def send_due(SM, hermes: Hermes) -> int:
    """Отправить всё, чему пришло время. Возвращает число отправленных."""
    if not hermes.can_notify:
        return 0
    sent = 0
    with SM() as db:
        q = select(Notice).where(Notice.sent_at.is_(None), Notice.due_at <= utcnow(), Notice.attempts < MAX_ATTEMPTS) \
            .order_by(Notice.id).limit(20)
        for n in db.scalars(q):
            send(hermes, n)
            sent += n.sent_at is not None
            db.commit()
    return sent
