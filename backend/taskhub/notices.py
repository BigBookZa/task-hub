"""Гермес пишет первым: сообщение уходит в Telegram через webhook Hermes без модели (deliver_only) и остаётся
в чате задачи. В тихие часы ждёт их конца; дайджесты и напоминания ко времени (now=True) приходят в свой час.
Отправляет планировщик раз в 30 секунд; неудачу повторяет всё реже, около четырёх часов: шлюз Гермеса мог
перезапускаться или не видеть Telegram."""
from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import services as S
from .hermes_client import Hermes, HermesError
from .models import Notice, Task, utcnow

PAUSE = (1, 2, 5, 15, 30, 60, 120)  # минут до следующей попытки
MAX_ATTEMPTS = len(PAUSE) + 1


def _t(s: str) -> time:
    h, m = s.split(":")
    return time(int(h), int(m))


def utc(local: datetime) -> datetime:
    """Время по часам приложения → UTC без пояса, как в базе."""
    return (local - clock.shift()).astimezone(timezone.utc).replace(tzinfo=None)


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
    return utc(out)


def add(db: Session, kind: str, text: str, task_id: int | None = None, now: bool = False, limit: int = 2000,
        key: str | None = None, until: datetime | None = None) -> Notice:
    """key — о чём сообщение (known: второй раз о том же не пишем); until — позже этого часа (UTC) отправлять незачем."""
    n = Notice(kind=kind, text=text.strip()[:limit], task_id=task_id, due_at=utcnow() if now else due_time(db), key=key,
               until=until)
    db.add(n)
    db.flush()
    return n


def known(db: Session, key: str) -> bool:
    return db.scalar(select(Notice.id).where(Notice.key == key).limit(1)) is not None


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
        if n.attempts < MAX_ATTEMPTS:
            n.due_at = utcnow() + timedelta(minutes=PAUSE[n.attempts - 1])


def send_due(SM, hermes: Hermes) -> int:
    """Отправить всё, чему пришло время. Возвращает число отправленных."""
    if not hermes.can_notify:
        return 0
    sent = 0
    with SM() as db:
        q = select(Notice).where(Notice.sent_at.is_(None), Notice.due_at <= utcnow(), Notice.attempts < MAX_ATTEMPTS) \
            .order_by(Notice.id).limit(20)
        for n in db.scalars(q):
            if n.until is not None and n.until <= utcnow():  # дело уже началось — напоминать поздно
                n.attempts, n.error = MAX_ATTEMPTS, n.error or "не успело вовремя"
            else:
                send(hermes, n)
                sent += n.sent_at is not None
            db.commit()
    return sent
